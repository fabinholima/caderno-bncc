import { compactCardProfile } from '../../lib/compact-assessment.mjs';
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from '../api/node_modules/pg/lib/index.js';
import {
  reconcileCardReading,
  assertCardApplication,
} from './card-reading.mjs';
import { gradeSubmission } from '../api/submissions.mjs';
import {
  recordResultVersion,
  findDuplicateScan,
} from '../api/result-versions.mjs';
import { friendlyScanError } from '../api/scan-errors.mjs';
import {
  deleteScanImage,
  readScanImage,
  storeScanImage,
} from '../api/scan-image-storage.mjs';
import { tickEssayScans } from './essay-scans.mjs';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const python =
  process.env.OMR_PYTHON ||
  '/home/fabio/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3';
const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'read-card.py',
);
const runCommand = (command, args) =>
  new Promise((ok, no) => {
    const p = spawn(command, args);
    let o = '',
      e = '';
    p.stdout.on('data', (x) => (o += x));
    p.stderr.on('data', (x) => (e += x));
    p.on('error', no);
    p.on('close', (c) =>
      c === 0
        ? ok(o)
        : no(new Error(e || `${command} terminou com código ${c}`)),
    );
  });
const run = async (f, profile) =>
  JSON.parse(
    await runCommand(python, [
      script,
      f,
      typeof profile === 'string' ? profile : JSON.stringify(profile),
    ]),
  );

// Foto com vários cartões (dois ou mais QR de aluno válidos): um arquivo
// recortado por cartão, que segue o mesmo fluxo de uma página de PDF. Foto
// com um cartão só (ou falha no recorte) continua sendo lida inteira.
async function photoCards(photo, directory) {
  try {
    const split = JSON.parse(
      await runCommand(python, [script, photo, '--split', directory]),
    );
    if (split.length > 1) return split.map((card) => card.file);
  } catch {
    // Falha no recorte: a foto segue pelo caminho de sempre.
  }
  return [photo];
}

async function renderPdfCards(pdf, directory) {
  const info = await runCommand('pdfinfo', [pdf]);
  const pages = Number(/^Pages:\s+(\d+)$/m.exec(info)?.[1]);
  if (!Number.isInteger(pages) || pages < 1)
    throw new Error('Não foi possível identificar as páginas do PDF.');
  const output = path.join(directory, 'card');
  await runCommand('pdftoppm', ['-png', '-r', '200', pdf, output]);
  const files = (await readdir(directory))
    .filter((file) => /^card-\d+\.png$/.test(file))
    .sort((left, right) => {
      const page = (file) => Number(/\d+/.exec(file)?.[0]);
      return page(left) - page(right);
    });
  if (files.length !== pages)
    throw new Error('Nem todas as páginas do PDF puderam ser convertidas.');
  return files.map((file) => path.join(directory, file));
}

// Imagem de revisão: no storage quando configurado ([null, ref]); senão no banco ([bytes, null]).
async function reviewImageColumns(scanId, institutionId, card, contents) {
  if (!contents) return [null, null];
  const ref = await storeScanImage({
    institutionId,
    scanId,
    kind: 'review',
    mimeType: card.endsWith('.png') ? 'image/png' : 'image/jpeg',
    contents,
  });
  return ref ? [null, ref] : [contents, null];
}

async function processCard(
  scanId,
  card,
  sourcePage,
  sourcePages,
  institutionId,
  expectedApplicationId,
) {
  try {
    const reviewImage = await readFile(card);
    const reviewColumns = await reviewImageColumns(
      scanId,
      institutionId,
      card,
      reviewImage,
    );
    const identity = await run(card, '--qr-only');
    const a = await pool.query(
      `SELECT aps.id, aps.application_id, aps.assessment_version_id, av.snapshot,
              s.name, s.registration, ce.number, c.name AS class_name
       FROM application_students aps
       JOIN assessment_versions av ON av.id = aps.assessment_version_id
       JOIN students s ON s.id = aps.student_id
       JOIN assessment_applications aa ON aa.id = aps.application_id
       JOIN classes c ON c.id = aa.class_id
       LEFT JOIN class_enrollments ce
         ON ce.class_id = c.id AND ce.student_id = s.id
       WHERE aps.qr_payload=$1 AND aa.institution_id=$2 AND aa.status<>'cancelled'`,
      [identity.qrPayload, institutionId],
    );
    if (!a.rowCount) throw new Error('QR desconhecido');
    const assignment = a.rows[0];
    assertCardApplication(assignment, expectedApplicationId);
    const profile = compactCardProfile(
      assignment.snapshot.render?.template,
      assignment.snapshot.questions.length,
    ) || {
      labels: assignment.snapshot.questions.every(
        (question) => question.type === 'true_false',
      )
        ? ['C', 'E']
        : ['A', 'B', 'C', 'D', 'E'],
    };
    const raw = await run(card, profile);
    if (raw.qrPayload !== identity.qrPayload)
      throw new Error('A identificação do cartão mudou durante a leitura.');
    let result = reconcileCardReading(assignment.snapshot, raw);
    // A leitura gera somente um resultado provisório; a publicação ao aluno
    // depende da autorização do professor.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const duplicateOf = await findDuplicateScan(client, {
        applicationStudentId: assignment.id,
        scanId,
      });
      if (duplicateOf)
        result = {
          ...result,
          requiresReview: true,
          duplicateOfScanId: duplicateOf,
          reviewReason:
            'Já existe outro cartão deste aluno nesta aplicação. Compare as fotos e confirme qual leitura vale.',
        };
      let submissionId = null;
      let grade = null;
      if (!result.requiresReview) {
        grade = gradeSubmission(assignment.snapshot, {
          candidate: {
            name: assignment.name,
            class: assignment.class_name,
            number: assignment.number ? String(assignment.number) : '',
          },
          responses: result.answers.map((answer) => ({
            questionNumber: answer.questionNumber,
            selectedLabels: answer.selectedLabels,
          })),
        });
        const submission = await client.query(
          `INSERT INTO assessment_submissions
             (assessment_version_id,candidate,responses,result,score,max_score,requires_manual_review)
           VALUES($1,$2::jsonb,$3::jsonb,$4::jsonb,$5,$6,$7)
           RETURNING id`,
          [
            assignment.assessment_version_id,
            JSON.stringify(grade.candidate),
            JSON.stringify(grade.responses),
            JSON.stringify(grade.result),
            grade.score,
            grade.maxScore,
            grade.requiresManualReview,
          ],
        );
        submissionId = submission.rows[0].id;
      }
      // Um cartão duplicado não altera o resultado até o professor decidir.
      const version = duplicateOf
        ? null
        : await recordResultVersion(client, {
            applicationStudentId: assignment.id,
            source: 'omr',
            answers: result.answers,
            cardScanId: scanId,
            submissionId,
          });
      await client.query(
        `UPDATE card_scans
         SET status=$2,application_student_id=$3,result=$4::jsonb,
             submission_id=$5,source_page=$6,source_pages=$7,
             completed_at=now(),image_data='\\x',review_image_data=$8,
             review_image_ref=$9,error_message=NULL
         WHERE id=$1`,
        [
          scanId,
          result.requiresReview ? 'review' : 'completed',
          assignment.id,
          JSON.stringify({
            ...result,
            grade,
            resultVersionId: version?.versionId ?? null,
          }),
          submissionId,
          sourcePage,
          sourcePages,
          ...reviewColumns,
        ],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    const [reviewData, reviewRef] = await reviewImageColumns(
      scanId,
      institutionId,
      card,
      await readFile(card).catch(() => null),
    ).catch(() => [null, null]);
    const status = /QR Code não localizado|QR desconhecido/.test(error.message)
      ? 'review'
      : 'failed';
    const message = friendlyScanError(String(error.message)).slice(0, 1000);
    await pool.query(
      `UPDATE card_scans SET status=$2,error_message=$3,source_page=$4,
              source_pages=$5,completed_at=now(),image_data='\\x',
              review_image_data=$6,review_image_ref=$7 WHERE id=$1`,
      [scanId, status, message, sourcePage, sourcePages, reviewData, reviewRef],
    );
  }
}
async function tick() {
  const c = await pool.connect();
  let j;
  try {
    await c.query('BEGIN');
    const r = await c.query(
      "SELECT id,institution_id,uploaded_by,mime_type,image_data,image_ref,expected_application_id FROM card_scans WHERE status='queued' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1",
    );
    if (!r.rowCount) {
      await c.query('COMMIT');
      return;
    }
    j = r.rows[0];
    await c.query("UPDATE card_scans SET status='processing' WHERE id=$1", [
      j.id,
    ]);
    await c.query('COMMIT');
  } finally {
    c.release();
  }
  const d = await mkdtemp(path.join(tmpdir(), 'omr-'));
  try {
    const uploaded = path.join(
      d,
      j.mime_type === 'application/pdf'
        ? 'scan.pdf'
        : j.mime_type === 'image/png'
          ? 'scan.png'
          : 'scan.jpg',
    );
    const contents = await readScanImage(j.image_ref, j.image_data);
    if (!contents) throw new Error('Arquivo do cartão não encontrado.');
    await writeFile(uploaded, contents);
    const cards =
      j.mime_type === 'application/pdf'
        ? await renderPdfCards(uploaded, d)
        : await photoCards(uploaded, d);
    for (let index = 0; index < cards.length; index += 1) {
      let scanId = j.id;
      if (index > 0) {
        const child = await pool.query(
          `INSERT INTO card_scans
             (institution_id,uploaded_by,mime_type,image_data,status,
              parent_scan_id,source_page,source_pages,expected_application_id)
           VALUES($1,$2,$3,'\\x','processing',$4,$5,$6,$7) RETURNING id`,
          [
            j.institution_id,
            j.uploaded_by,
            j.mime_type,
            j.id,
            index + 1,
            cards.length,
            j.expected_application_id,
          ],
        );
        scanId = child.rows[0].id;
      }
      await processCard(
        scanId,
        cards[index],
        index + 1,
        cards.length,
        j.institution_id,
        j.expected_application_id,
      );
    }
    // O arquivo enviado já foi lido; a imagem de revisão fica guardada à parte.
    if (j.image_ref?.includes('/upload-')) {
      await pool.query(
        'UPDATE card_scans SET image_ref=NULL WHERE id=$1 AND image_ref=$2',
        [j.id, j.image_ref],
      );
      await deleteScanImage(j.image_ref).catch(() => {});
    }
  } catch (e) {
    await pool.query(
      "UPDATE card_scans SET status='failed',error_message=$2,completed_at=now() WHERE id=$1",
      [j.id, friendlyScanError(String(e.message)).slice(0, 1000)],
    );
  } finally {
    await rm(d, { recursive: true, force: true });
  }
}
// Cartões concluídos pela versão anterior durante a troca (antes desta
// versão assumir) viram publicação legada, como a migração 103 fez com os
// demais. A função é idempotente; repete-se depois para cobrir a sobreposição.
async function convertLegacyResults() {
  const result = await pool.query(
    'SELECT publish_legacy_scan_results() converted',
  );
  if (result.rows[0].converted)
    console.log(`Resultados legados convertidos: ${result.rows[0].converted}`);
}
for (const delay of [0, 5 * 60_000, 30 * 60_000])
  setTimeout(() => {
    convertLegacyResults().catch(console.error);
  }, delay);
console.log('Worker OMR ativo');
// Folhas de redação em lote: mesmo leitor de QR, fila própria.
const readEssayQr = async (file) =>
  (await run(file, '--qr-only')).qrPayload || '';
for (;;) {
  await tick().catch(console.error);
  await tickEssayScans({ readQr: readEssayQr, runCommand }).catch(
    console.error,
  );
  await new Promise((r) => setTimeout(r, 1500));
}
