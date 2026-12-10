import path from 'node:path';
import { Readable } from 'node:stream';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import {
  copyFile,
  mkdtemp,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { pool } from './db.mjs';
import { readRenderArtifact } from './render-artifact-storage.mjs';
import {
  answerCardPageNumber,
  examPagesWithoutAnswerCard,
  parsePdfPageCount,
  selectFinalAnswerCardPage,
} from './answer-card-batches.mjs';
import { blankPagesToEvenCount, blankPdfBuffer } from './duplex-batches.mjs';
import { isCompactTemplate } from '../../lib/compact-assessment.mjs';
import { renderStudentPairPdf } from '../renderer/card-sheet.mjs';
import { zintQrPng } from '../renderer/student-qr.mjs';

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const outputRoot = path.resolve(
  projectRoot,
  process.env.RENDER_OUTPUT_DIR || 'outputs/renders',
);
const execFileAsync = promisify(execFile);

export function formatRenderJob(row) {
  const completed = row.status === 'completed';
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    error: row.status === 'failed' ? row.error_message : null,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    downloads: completed
      ? {
          prova: `/api/render-jobs/${row.id}/prova`,
          gabarito: `/api/render-jobs/${row.id}/gabarito`,
          provaTex: `/api/render-jobs/${row.id}/prova.tex`,
          gabaritoTex: `/api/render-jobs/${row.id}/gabarito.tex`,
          ...(row.output_manifest?.gabaritoDuploPdf
            ? { gabaritoDuplo: `/api/render-jobs/${row.id}/gabarito-duplo` }
            : {}),
        }
      : null,
  };
}

export async function getRenderJobStatus({ institutionId, jobId }) {
  const result = await pool.query({
    text: `SELECT rj.id, rj.status, rj.error_message, rj.created_at,
                  rj.completed_at, rj.output_manifest, av.code
           FROM render_jobs rj
           JOIN assessment_versions av ON av.id = rj.assessment_version_id
           JOIN assessments a ON a.id = av.assessment_id
           WHERE rj.id = $1 AND a.institution_id = $2`,
    values: [jobId, institutionId],
  });
  if (!result.rowCount) return null;
  return formatRenderJob(result.rows[0]);
}

export async function getRenderFile({
  institutionId,
  jobId,
  kind,
  format = 'pdf',
}) {
  const result = await pool.query({
    text: `SELECT rj.status, rj.output_manifest
           FROM render_jobs rj
           JOIN assessment_versions av ON av.id = rj.assessment_version_id
           JOIN assessments a ON a.id = av.assessment_id
           WHERE rj.id = $1 AND a.institution_id = $2`,
    values: [jobId, institutionId],
  });
  if (!result.rowCount)
    return { status: 404, error: 'Arquivo não encontrado.' };
  if (result.rows[0].status === 'failed')
    return { status: 422, error: 'A composição do PDF falhou.' };
  if (result.rows[0].status !== 'completed')
    return { status: 409, error: 'O PDF ainda está sendo composto.' };
  const key =
    format === 'tex'
      ? kind === 'gabarito'
        ? 'answerKeySource'
        : 'studentSource'
      : kind === 'gabarito-duplo'
        ? 'gabaritoDuploPdf'
        : kind === 'gabarito'
          ? 'answerKeyPdf'
          : 'studentPdf';
  const entry = result.rows[0].output_manifest?.[key];
  try {
    const contents = await readRenderArtifact({ entry, outputRoot });
    return {
      status: 200,
      size: contents.length,
      stream: Readable.from([contents]),
    };
  } catch (error) {
    if (/Manifesto|Provedor/.test(error.message))
      return { status: 500, error: error.message };
    return {
      status: 410,
      error: 'O arquivo foi processado, mas não está mais disponível.',
    };
  }
}

export function applicationBatchState(rows) {
  if (!rows.length)
    return { status: 422, error: 'A aplicação não possui alunos.' };
  const failed = rows.filter((row) => row.status === 'failed').length;
  if (failed)
    return {
      status: 422,
      error: `${failed} PDF(s) individual(is) falharam na composição.`,
    };
  const pending = rows.filter((row) => row.status !== 'completed').length;
  if (pending)
    return {
      status: 409,
      error: `${pending} PDF(s) individual(is) ainda estão sendo compostos.`,
    };
  return { status: 200 };
}

// Alunos sem número na turma saem com o campo "Nº" em branco na prova.
export function missingNumberWarning(rows) {
  const missing = rows.filter(
    (row) => row.student_number === null || row.student_number === undefined,
  ).length;
  if (!missing) return null;
  return `${missing} aluno(s) sem número na turma: o Nº sai em branco na prova. Cadastre o número na turma antes de imprimir.`;
}

// Monta o snapshot de um aluno como o worker faz antes de desenhar o cartão.
function studentBatchSnapshot(job) {
  const snapshot = job.snapshot;
  return {
    ...snapshot,
    assessment: {
      ...snapshot.assessment,
      header: { ...snapshot.assessment?.header, className: job.class_name },
    },
    candidate: {
      name: job.student_name,
      registration: job.registration,
      number: job.student_number,
      photoDataUrl: '',
    },
    version: { ...snapshot.version, qrPayload: job.qr_payload },
  };
}

// Folhas A4 com dois cartões de alunos (um em cima, outro embaixo). Cada folha
// é uma página, seguida de verso em branco, como nos cartões individuais.
async function pairedAnswerCardSources(rows, batchDirectory, blankPath) {
  const snapshots = rows.map(studentBatchSnapshot);
  const sources = [];
  for (let index = 0; index < snapshots.length; index += 2) {
    const first = snapshots[index];
    const second = snapshots[index + 1] ?? null;
    const pdf = await renderStudentPairPdf(first, second, {
      qrPngs: [
        await zintQrPng(first.version?.qrPayload),
        second ? await zintQrPng(second.version?.qrPayload) : null,
      ],
    });
    const file = path.join(batchDirectory, `sheet-${index / 2 + 1}.pdf`);
    await writeFile(file, pdf);
    sources.push(file, blankPath);
  }
  return sources;
}

export async function getApplicationBatchFile({
  institutionId,
  applicationId,
  kind = 'exam',
  layout = 'uma',
}) {
  const application = await pool.query({
    text: `SELECT aa.id,aa.status
           FROM assessment_applications aa
           WHERE aa.id = $1 AND aa.institution_id = $2`,
    values: [applicationId, institutionId],
  });
  if (!application.rowCount)
    return { status: 404, error: 'Aplicação não encontrada.' };
  if (application.rows[0].status === 'cancelled')
    return { status: 409, error: 'A aplicação foi cancelada.' };

  // Transferidos e remanejados saem do lote de provas e de cartões: não
  // recebem material impresso da turma.
  const jobs = await pool.query({
    text: `SELECT rj.status, rj.output_manifest, rj.template_version, ce.number AS student_number,
                  av.snapshot, aps.qr_payload, s.name AS student_name, s.registration,
                  cl.name AS class_name
           FROM application_students aps
           JOIN students s ON s.id = aps.student_id
           LEFT JOIN class_enrollments ce
             ON ce.student_id = s.id
            AND ce.class_id = (
              SELECT class_id FROM assessment_applications WHERE id = aps.application_id
            )
           LEFT JOIN render_jobs rj ON rj.application_student_id = aps.id
           LEFT JOIN assessment_versions av ON av.id = rj.assessment_version_id
           LEFT JOIN classes cl ON cl.id = (
             SELECT class_id FROM assessment_applications WHERE id = aps.application_id
           )
           WHERE aps.application_id = $1
             AND COALESCE(s.status, '') NOT IN ('transferido', 'remanejado')
           ORDER BY ce.number NULLS LAST, s.name, aps.id`,
    values: [applicationId],
  });
  if (kind === 'answer-card' && !jobs.rowCount)
    return {
      status: 422,
      error: 'Nenhum aluno desta aplicação precisa de cartão-resposta.',
    };
  const state = applicationBatchState(jobs.rows);
  if (state.error) return state;
  const pairedLayout = kind === 'answer-card' && layout === 'duas';
  if (
    kind === 'answer-card' &&
    !pairedLayout &&
    jobs.rows.some((job) => job.template_version === 'compacto-50-v1')
  )
    return {
      status: 422,
      error:
        'O cartão-resposta de 50 questões é uma folha isolada: use o lote com duas folhas por A4.',
    };
  if (
    pairedLayout &&
    jobs.rows.some((job) => !isCompactTemplate(job.template_version))
  )
    return {
      status: 422,
      error:
        'As duas folhas por A4 estão disponíveis somente nos modelos compactos.',
    };
  const batchDirectory = await mkdtemp(path.join(tmpdir(), 'caderno-batch-'));
  try {
    const sources = [];
    const blankPath = path.join(batchDirectory, 'blank-page.pdf');
    await writeFile(blankPath, blankPdfBuffer());
    // No layout em duas folhas, os cartões são montados a partir dos dados do aluno.
    const perStudentJobs = pairedLayout ? [] : jobs.rows;
    for (const [index, job] of perStudentJobs.entries()) {
      const contents = await readRenderArtifact({
        entry: job.output_manifest?.studentPdf,
        outputRoot,
      });
      const source = path.join(batchDirectory, `${index + 1}.pdf`);
      await writeFile(source, contents);
      const info = await execFileAsync('pdfinfo', [source], {
        timeout: 30_000,
        maxBuffer: 1_000_000,
      });
      const pageCount = parsePdfPageCount(info.stdout);
      if (!pageCount)
        throw new Error('Não foi possível identificar as páginas da prova.');
      // Frente e verso: cada aluno termina em folha completa.
      let sheetPages = pageCount;
      if (kind === 'answer-card') {
        const pagePrefix = `${index + 1}-page-`;
        const cardPage = answerCardPageNumber(job.template_version, pageCount);
        if (!cardPage)
          throw new Error(
            'Não foi possível localizar a página do cartão-resposta.',
          );
        await execFileAsync(
          'pdfseparate',
          [
            '-f',
            String(cardPage),
            '-l',
            String(cardPage),
            source,
            path.join(batchDirectory, `${pagePrefix}%d.pdf`),
          ],
          { timeout: 60_000, maxBuffer: 1_000_000 },
        );
        const pageFile = selectFinalAnswerCardPage(
          await readdir(batchDirectory),
          pagePrefix,
        );
        if (!pageFile)
          throw new Error(
            'Não foi possível localizar a página do cartão-resposta.',
          );
        sources.push(path.join(batchDirectory, pageFile));
        sheetPages = 1;
      } else {
        const lastExamPage = examPagesWithoutAnswerCard(
          job.template_version,
          pageCount,
        );
        if (lastExamPage && lastExamPage < pageCount) {
          const pagePrefix = `${index + 1}-exam-`;
          await execFileAsync(
            'pdfseparate',
            [
              '-f',
              '1',
              '-l',
              String(lastExamPage),
              source,
              path.join(batchDirectory, `${pagePrefix}%d.pdf`),
            ],
            { timeout: 60_000, maxBuffer: 1_000_000 },
          );
          for (let page = 1; page <= lastExamPage; page++)
            sources.push(path.join(batchDirectory, `${pagePrefix}${page}.pdf`));
          sheetPages = lastExamPage;
        } else {
          sources.push(source);
        }
      }
      if (blankPagesToEvenCount(sheetPages)) sources.push(blankPath);
    }
    if (pairedLayout)
      sources.push(
        ...(await pairedAnswerCardSources(
          jobs.rows,
          batchDirectory,
          blankPath,
        )),
      );
    const destination = path.join(
      batchDirectory,
      `${applicationId}-${crypto.randomUUID()}.pdf`,
    );
    if (sources.length === 1) await copyFile(sources[0], destination);
    else
      await execFileAsync('pdfunite', [...sources, destination], {
        timeout: 120_000,
        maxBuffer: 1_000_000,
      });
    const file = await stat(destination);
    let cleanupPromise;
    return {
      status: 200,
      size: file.size,
      warning: missingNumberWarning(jobs.rows),
      stream: createReadStream(destination),
      cleanup: () =>
        (cleanupPromise ??= rm(batchDirectory, {
          recursive: true,
          force: true,
        })),
    };
  } catch (error) {
    await rm(batchDirectory, { recursive: true, force: true });
    if (/Manifesto|Provedor/.test(error.message))
      return { status: 500, error: error.message };
    return {
      status: 500,
      error: `Não foi possível montar o PDF em lote: ${String(error.message).slice(0, 300)}`,
    };
  }
}

export async function streamApplicationBatchFile(
  response,
  file,
  filename,
  corsHeaders,
) {
  response.writeHead(200, {
    'content-type': 'application/pdf',
    'content-length': file.size,
    'content-disposition': `attachment; filename="${filename}"`,
    ...(file.warning
      ? { 'x-batch-warning': encodeURIComponent(file.warning) }
      : {}),
    ...corsHeaders(response),
  });
  try {
    await pipeline(file.stream, response);
  } catch (error) {
    console.error('Falha ao transmitir PDF em lote:', error);
    response.destroy();
  } finally {
    await file.cleanup?.();
  }
}
