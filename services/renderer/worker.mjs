import { resolveContextImageReferences } from '../../lib/context-image-references.mjs';
import { mkdir, open, readFile, stat, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { renderAssessment } from './render-contract.mjs';
import { renderCardSheetPdf } from './card-sheet.mjs';
import { isCompactTemplate } from '../../lib/compact-assessment.mjs';
import { renderClassReport, renderStudentReport } from './report-contract.mjs';
import {
  storeRenderArtifact,
  storeRenderDependencies,
} from '../api/render-artifact-storage.mjs';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const outputRoot = path.resolve(
  projectRoot,
  process.env.RENDER_OUTPUT_DIR || 'outputs/renders',
);
// O wrapper `context` depende do índice de scripts do mtxrun e falha em
// caches persistentes recém-criados. Use sempre o mtxrun com o caminho
// absoluto do script, mesmo se o serviço ainda tiver variáveis antigas.
const contextViaMtxrun = true;
const contextBin =
  process.env.CONTEXT_MTXRUN_BIN ||
  '/opt/context/tex/texmf-linux-64/bin/mtxrun';
const contextScript =
  process.env.CONTEXT_SCRIPT ||
  '/opt/context/tex/texmf-context/scripts/context/lua/mtx-context.lua';
const interval = Number(process.env.RENDER_POLL_MS || 3000);
const renderTimeout = Number(process.env.RENDER_TIMEOUT_MS || 300_000);

async function claimJob() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT rj.id, rj.template_version, av.snapshot,
             aps.qr_payload, s.name AS student_name, s.registration,
             s.selfie_data_url AS student_photo,
             ce.number AS student_number, c.name AS class_name
      FROM render_jobs rj
      JOIN assessment_versions av ON av.id = rj.assessment_version_id
      LEFT JOIN application_students aps ON aps.id = rj.application_student_id
      LEFT JOIN students s ON s.id = aps.student_id
      LEFT JOIN assessment_applications aa ON aa.id = aps.application_id
      LEFT JOIN classes c ON c.id = aa.class_id
      LEFT JOIN class_enrollments ce ON ce.class_id = c.id AND ce.student_id = s.id
      WHERE rj.status = 'queued' AND rj.renderer = 'context-lmtx'
        AND (aps.id IS NULL OR aa.status <> 'cancelled')
      ORDER BY rj.created_at
      FOR UPDATE OF rj SKIP LOCKED LIMIT 1`);
    if (!result.rowCount) {
      await client.query('COMMIT');
      return null;
    }
    await client.query(
      "UPDATE render_jobs SET status = 'running', error_message = NULL WHERE id = $1",
      [result.rows[0].id],
    );
    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function claimReportJob() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT job.id, snapshot.snapshot
      FROM application_report_render_jobs job
      JOIN application_report_snapshots snapshot ON snapshot.id = job.report_snapshot_id
      WHERE job.status = 'queued' AND job.renderer = 'context-lmtx'
      ORDER BY job.created_at
      FOR UPDATE OF job SKIP LOCKED LIMIT 1`);
    if (!result.rowCount) {
      await client.query('COMMIT');
      return null;
    }
    await client.query(
      "UPDATE application_report_render_jobs SET status = 'running', error_message = NULL WHERE id = $1",
      [result.rows[0].id],
    );
    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// O ConTeXt compila conteúdo de usuários: recebe só o que precisa para achar
// binários, fontes e cache, nunca os segredos do processo (banco, S3, OAuth).
const contextVariable =
  /^(?:PATH|HOME|USER|LANG|LANGUAGE|LC_[A-Z]+|TZ|TMPDIR|SOURCE_DATE_EPOCH|OSFONTDIR|TEXMF[A-Z_]*|TEXINPUTS|SELFAUTO[A-Z_]*|MTX[A-Z_]*|CONTEXT[A-Z_]*)$/;

export function contextEnvironment(environment = process.env) {
  const allowed = Object.fromEntries(
    Object.entries(environment).filter(([name]) => contextVariable.test(name)),
  );
  return {
    ...allowed,
    TEXMFCACHE: environment.TEXMFCACHE || path.join(outputRoot, '.tex-cache'),
  };
}

// A saída do ConTeXt é longa e o erro aparece no fim ou em linhas "error":
// guarde essas linhas e o final da saída, não o começo (só carregamento).
export function renderErrorMessage(message, limit = 4000) {
  const text = String(message ?? '');
  if (text.length <= limit) return text;
  const errorLines = text
    .split('\n')
    .filter((line) => /error|fatal|^!/i.test(line))
    .slice(0, 10)
    .join('\n')
    .slice(0, Math.floor(limit / 2));
  const tail = text.slice(-(limit - errorLines.length - 5));
  return errorLines ? `${errorLines}\n…\n${tail}` : tail;
}

export function compile(source, cwd, resultName) {
  return new Promise((resolve, reject) => {
    const contextArgs = [
      '--autogenerate',
      '--batchmode',
      `--result=${resultName}`,
      path.basename(source),
    ];
    const child = spawn(
      contextBin,
      contextViaMtxrun
        ? ['--script', contextScript, ...contextArgs]
        : contextArgs,
      {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: contextEnvironment(),
      },
    );
    let output = '';
    const capture = (chunk) => {
      output = `${output}${chunk}`.slice(-100_000);
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', (chunk) => {
      capture(chunk);
    });
    child.on('error', reject);
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`ConTeXt excedeu o limite de ${renderTimeout} ms.`));
    }, renderTimeout);
    child.on('close', (code) => {
      clearTimeout(timer);
      return code === 0
        ? resolve(output)
        : reject(new Error(output || `ConTeXt terminou com código ${code}.`));
    });
  });
}

export async function validatePdf(file) {
  const metadata = await stat(file);
  if (metadata.size < 100)
    throw new Error('O ConTeXt produziu um arquivo PDF vazio ou incompleto.');
  const handle = await open(file, 'r');
  try {
    const signature = Buffer.alloc(5);
    await handle.read(signature, 0, signature.length, 0);
    if (signature.toString('ascii') !== '%PDF-')
      throw new Error('A saída do ConTeXt não é um PDF válido.');
  } finally {
    await handle.close();
  }
  return metadata.size;
}

export async function compileAndValidate(source, cwd, resultName) {
  // A prévia de uma questão chama o compilador diretamente, sem passar por
  // render(). Garanta que o cache gravável do ConTeXt exista também nesse fluxo.
  await mkdir(path.join(outputRoot, '.tex-cache'), { recursive: true });
  const pdf = path.join(cwd, `${resultName}.pdf`);
  // Em uma instalação TeX Live nova, as primeiras passagens podem apenas
  // construir o índice de scripts e o formato LMTX. Tente novamente somente
  // quando o compilador terminar sem erro, mas ainda não produzir o PDF.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const output = await compile(source, cwd, resultName);
    try {
      return await validatePdf(pdf);
    } catch (error) {
      if (error?.code !== 'ENOENT' || attempt === 3) {
        throw error?.code === 'ENOENT'
          ? new Error(
              `ConTeXt terminou sem produzir ${resultName}.pdf.\n${output}`,
            )
          : error;
      }
    }
  }
}

export async function materializeStudentPhoto(snapshot, directory) {
  const dataUrl = snapshot.student?.selfieDataUrl;
  if (!dataUrl) return snapshot;
  const student = { ...snapshot.student, selfieDataUrl: undefined };
  const match = dataUrl.match(
    /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/,
  );
  const contents = match ? Buffer.from(match[2], 'base64') : Buffer.alloc(0);
  const isPng =
    match?.[1] === 'png' &&
    contents.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const isJpeg =
    match?.[1] === 'jpeg' &&
    contents[0] === 0xff &&
    contents[1] === 0xd8 &&
    contents.at(-2) === 0xff &&
    contents.at(-1) === 0xd9;
  // Foto inválida não impede o relatório: ele sai sem a foto.
  if (contents.length > 400_000 || (!isPng && !isJpeg))
    return { ...snapshot, student };
  const fileName = `student-photo.${isPng ? 'png' : 'jpg'}`;
  await writeFile(path.join(directory, fileName), contents);
  return { ...snapshot, student: { ...student, photoFileName: fileName } };
}

// Grava uma imagem PNG ou JPEG (data URL, até 400 KB) para o ConTeXt e
// devolve o nome do arquivo. Confere a assinatura do arquivo, não só o tipo.
async function writeImageDataUrl(dataUrl, directory, baseName, label) {
  const match = dataUrl.match(
    /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/,
  );
  if (!match) throw new Error(`${label} inválido.`);
  const contents = Buffer.from(match[2], 'base64');
  if (!contents.length || contents.length > 400_000)
    throw new Error(`${label} vazio ou maior que 400 KB.`);
  const isPng =
    match[1] === 'png' &&
    contents.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const isJpeg =
    match[1] === 'jpeg' &&
    contents[0] === 0xff &&
    contents[1] === 0xd8 &&
    contents.at(-2) === 0xff &&
    contents.at(-1) === 0xd9;
  if (!isPng && !isJpeg)
    throw new Error(
      `O conteúdo de ${label.toLowerCase()} não corresponde a PNG ou JPEG.`,
    );
  const fileName = `${baseName}.${isPng ? 'png' : 'jpg'}`;
  await writeFile(path.join(directory, fileName), contents);
  return fileName;
}

export async function materializeInstitutionLogo(snapshot, directory) {
  const dataUrl = snapshot.institution?.logoDataUrl;
  if (!dataUrl) return snapshot;
  const fileName = await writeImageDataUrl(
    dataUrl,
    directory,
    'institution-logo',
    'Logotipo institucional',
  );
  return {
    ...snapshot,
    institution: {
      ...snapshot.institution,
      logoDataUrl: undefined,
      logoFileName: fileName,
    },
  };
}

// Foto do aluno no cartão-resposta: só quando a prova foi criada com essa
// opção e o cartão é de um aluno da turma. Foto ausente ou inválida não
// impede a prova; o cartão mostra o espaço "sem foto".
export async function materializeCandidatePhoto(snapshot, directory) {
  const dataUrl = snapshot.candidate?.photoDataUrl;
  const { photoDataUrl: _photo, ...candidate } = snapshot.candidate ?? {};
  if (!snapshot.candidate) return snapshot;
  if (!snapshot.render?.showStudentPhoto || !dataUrl)
    return { ...snapshot, candidate };
  try {
    const photoFileName = await writeImageDataUrl(
      dataUrl,
      directory,
      'student-photo',
      'Foto do aluno',
    );
    return { ...snapshot, candidate: { ...candidate, photoFileName } };
  } catch {
    return { ...snapshot, candidate };
  }
}

export async function materializeQuestionImages(snapshot, directory) {
  let imageNumber = 0;
  const convertSvgToPdf = (svgFile, pdfFile) =>
    new Promise((resolve, reject) => {
      const child = spawn('rsvg-convert', [
        '--format=pdf',
        `--output=${pdfFile}`,
        svgFile,
      ]);
      let error = '';
      child.stderr.on('data', (chunk) => (error += chunk));
      child.on('error', reject);
      child.on('close', (code) =>
        code === 0
          ? resolve()
          : reject(
              new Error(error || `rsvg-convert terminou com código ${code}.`),
            ),
      );
    });
  const materializeNodes = async (nodes = []) =>
    Promise.all(
      nodes.map(async (node) => {
        if (node.type === 'chemicalStructure' && node.smiles) {
          const source = node.approved ? node.svgDataUrl : node.originalDataUrl;
          const svgMatch = String(source ?? '').match(
            /^data:image\/svg\+xml;base64,([A-Za-z0-9+/]+={0,2})$/,
          );
          if (node.approved && svgMatch) {
            const contents = Buffer.from(svgMatch[1], 'base64');
            const svg = contents.toString('utf8');
            if (
              !contents.length ||
              contents.length > 400_000 ||
              !/^<svg\b/i.test(svg) ||
              /<(?:script|foreignObject|iframe|image)\b|\bon\w+\s*=/i.test(svg)
            )
              throw new Error('SVG da estrutura química inválido.');
            imageNumber += 1;
            const baseName = `chemical-structure-${imageNumber}`;
            const svgFile = path.join(directory, `${baseName}.svg`);
            const fileName = `${baseName}.pdf`;
            await writeFile(svgFile, contents);
            await convertSvgToPdf(svgFile, path.join(directory, fileName));
            return {
              ...node,
              svgDataUrl: undefined,
              originalDataUrl: undefined,
              fileName,
            };
          }
          if (!node.approved && !node.originalDataUrl)
            throw new Error(
              'A estrutura química precisa ser aprovada ou manter a imagem original.',
            );
        }
        if (node.type !== 'image' && node.type !== 'chemicalStructure')
          return node;
        const dataUrl =
          node.type === 'chemicalStructure'
            ? node.originalDataUrl
            : node.dataUrl;
        const match = String(dataUrl ?? '').match(
          /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/,
        );
        if (!match) throw new Error('Imagem de questão inválida.');
        const contents = Buffer.from(match[2], 'base64');
        if (!contents.length || contents.length > 400_000)
          throw new Error('Imagem de questão vazia ou maior que 400 KB.');
        const isPng =
          match[1] === 'png' &&
          contents
            .subarray(0, 8)
            .equals(Buffer.from('89504e470d0a1a0a', 'hex'));
        const isJpeg =
          match[1] === 'jpeg' &&
          contents[0] === 0xff &&
          contents[1] === 0xd8 &&
          contents.at(-2) === 0xff &&
          contents.at(-1) === 0xd9;
        if (!isPng && !isJpeg)
          throw new Error(
            'O conteúdo da imagem não corresponde a PNG ou JPEG.',
          );
        imageNumber += 1;
        const fileName = `${node.type === 'chemicalStructure' ? 'chemical-structure' : 'question-image'}-${imageNumber}.${isPng ? 'png' : 'jpg'}`;
        await writeFile(path.join(directory, fileName), contents);
        return {
          ...node,
          dataUrl: undefined,
          originalDataUrl: undefined,
          svgDataUrl: undefined,
          fileName,
        };
      }),
    ).then(resolveContextImageReferences);
  const sections = [];
  for (const section of snapshot.sections ?? []) {
    const questions = [];
    for (const question of section.questions ?? []) {
      const alternatives = [];
      for (const alternative of question.alternatives ?? [])
        alternatives.push({
          ...alternative,
          content: await materializeNodes(alternative.content),
        });
      questions.push({
        ...question,
        statement: await materializeNodes(question.statement),
        alternatives,
        answer: {
          ...question.answer,
          explanation: await materializeNodes(question.answer?.explanation),
        },
      });
    }
    sections.push({ ...section, questions });
  }
  const sharedTexts = [];
  for (const text of snapshot.sharedTexts ?? [])
    sharedTexts.push({
      ...text,
      content: await materializeNodes(text.content),
    });
  return {
    ...snapshot,
    sections,
    questions: sections.flatMap((section) => section.questions),
    ...(snapshot.sharedTexts ? { sharedTexts } : {}),
  };
}

export async function materializeVersionQr(snapshot, directory) {
  const payload = String(snapshot.version?.qrPayload || '');
  if (!payload) return snapshot;
  if (!/^CBS?1:[0-9a-f-]{36}:[0-9a-f]{20}$/.test(payload))
    throw new Error('Identificador QR inválido.');
  const fileName = 'assessment-qr.png';
  await new Promise((resolve, reject) => {
    const child = spawn('zint', [
      '--barcode=58',
      `--data=${payload}`,
      '--scale=3',
      '--border=2',
      `--output=${path.join(directory, fileName)}`,
    ]);
    let error = '';
    child.stderr.on('data', (chunk) => (error += chunk));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(error || `Zint terminou com código ${code}.`)),
    );
  });
  return {
    ...snapshot,
    version: { ...snapshot.version, qrFileName: fileName },
  };
}

export async function render(job) {
  const directory = path.join(outputRoot, job.id);
  await mkdir(directory, { recursive: true });
  await mkdir(path.join(outputRoot, '.tex-cache'), { recursive: true });
  const personalizedSnapshot = job.student_name
    ? {
        ...job.snapshot,
        assessment: {
          ...job.snapshot.assessment,
          header: {
            ...job.snapshot.assessment?.header,
            className: job.class_name,
          },
        },
        candidate: {
          name: job.student_name,
          registration: job.registration,
          number: job.student_number,
          photoDataUrl: job.student_photo || '',
        },
        version: { ...job.snapshot.version, qrPayload: job.qr_payload },
      }
    : job.snapshot;
  const withLogo = await materializeInstitutionLogo(
    personalizedSnapshot,
    directory,
  );
  const withPhoto = await materializeCandidatePhoto(withLogo, directory);
  const withImages = await materializeQuestionImages(withPhoto, directory);
  const snapshot = await materializeVersionQr(withImages, directory);
  const studentSource = path.join(directory, 'prova.tex');
  const answerKeySource = path.join(directory, 'gabarito.tex');
  await writeFile(
    studentSource,
    renderAssessment({
      ...snapshot,
      render: {
        ...snapshot.render,
        mode: 'student',
        template: job.template_version || snapshot.render?.template,
      },
    }),
    'utf8',
  );
  await writeFile(
    answerKeySource,
    renderAssessment({
      ...snapshot,
      render: {
        ...snapshot.render,
        mode: 'answer-key',
        template: job.template_version || snapshot.render?.template,
      },
    }),
    'utf8',
  );
  await compileAndValidate(studentSource, directory, 'prova');
  await compileAndValidate(answerKeySource, directory, 'gabarito');
  // Gabarito duplo: cartão do aluno e gabarito na mesma folha A4 (modelos
  // compactos). Gerado diretamente em PDF, sem ConTeXt.
  const duplicateSheet =
    Boolean(snapshot.render?.gabaritoDuplo) &&
    isCompactTemplate(snapshot.render?.template);
  if (duplicateSheet) {
    const qrPng = snapshot.version?.qrFileName
      ? await readFile(path.join(directory, snapshot.version.qrFileName)).catch(
          () => null,
        )
      : null;
    await writeFile(
      path.join(directory, 'gabarito-duplo.pdf'),
      await renderCardSheetPdf(
        {
          ...snapshot,
          render: { ...snapshot.render, mode: 'student' },
        },
        { qrPng },
      ),
    );
  }
  const dependencies = await storeRenderDependencies({
    directory,
    jobId: job.id,
  });
  const artifact = (name, contentType) =>
    storeRenderArtifact({
      key: `renders/${job.id}/${name}`,
      file: path.join(directory, name),
      contentType,
      legacyRelative: path.join(job.id, name),
    });
  const [studentPdf, answerKeyPdf, storedStudentSource, storedAnswerKeySource] =
    await Promise.all([
      artifact('prova.pdf', 'application/pdf'),
      artifact('gabarito.pdf', 'application/pdf'),
      artifact('prova.tex', 'text/plain; charset=utf-8'),
      artifact('gabarito.tex', 'text/plain; charset=utf-8'),
    ]);
  const gabaritoDuploPdf = duplicateSheet
    ? await artifact('gabarito-duplo.pdf', 'application/pdf')
    : null;
  await pool.query(
    "UPDATE render_jobs SET status = 'completed', completed_at = now(), output_manifest = $2::jsonb WHERE id = $1",
    [
      job.id,
      JSON.stringify({
        studentPdf,
        answerKeyPdf,
        dependencies,
        pdfCacheExpiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
        studentSource: storedStudentSource,
        answerKeySource: storedAnswerKeySource,
        ...(gabaritoDuploPdf ? { gabaritoDuploPdf } : {}),
      }),
    ],
  );
  await pool.query(
    `INSERT INTO usage_events(institution_id,kind,quantity,metadata)
     SELECT a.institution_id,'render',1,$2::jsonb
     FROM render_jobs rj JOIN assessment_versions av ON av.id=rj.assessment_version_id
     JOIN assessments a ON a.id=av.assessment_id WHERE rj.id=$1`,
    [job.id, JSON.stringify({ renderJobId: job.id })],
  );
}

export async function tick() {
  const job = await claimJob();
  if (!job) {
    const reportJob = await claimReportJob();
    if (!reportJob) return;
    try {
      const directory = path.join(outputRoot, 'reports', reportJob.id);
      await mkdir(directory, { recursive: true });
      const source = path.join(directory, 'relatorio.tex');
      const renderReport =
        reportJob.snapshot?.scope?.type === 'student'
          ? renderStudentReport
          : renderClassReport;
      const reportSnapshot =
        reportJob.snapshot?.scope?.type === 'student'
          ? await materializeStudentPhoto(reportJob.snapshot, directory)
          : reportJob.snapshot;
      await writeFile(source, renderReport(reportSnapshot), 'utf8');
      await compileAndValidate(source, directory, 'relatorio');
      const [pdf, storedSource] = await Promise.all([
        storeRenderArtifact({
          key: `reports/${reportJob.id}/relatorio.pdf`,
          file: path.join(directory, 'relatorio.pdf'),
          contentType: 'application/pdf',
          legacyRelative: path.join('reports', reportJob.id, 'relatorio.pdf'),
        }),
        storeRenderArtifact({
          key: `reports/${reportJob.id}/relatorio.tex`,
          file: source,
          contentType: 'text/plain; charset=utf-8',
          legacyRelative: path.join('reports', reportJob.id, 'relatorio.tex'),
        }),
      ]);
      await pool.query(
        "UPDATE application_report_render_jobs SET status = 'completed', completed_at = now(), output_manifest = $2::jsonb WHERE id = $1",
        [
          reportJob.id,
          JSON.stringify({
            pdf,
            source: storedSource,
          }),
        ],
      );
    } catch (error) {
      await pool.query(
        "UPDATE application_report_render_jobs SET status = 'failed', completed_at = now(), error_message = $2 WHERE id = $1",
        [reportJob.id, renderErrorMessage(error.message)],
      );
    }
    return;
  }
  try {
    await render(job);
  } catch (error) {
    await pool.query(
      "UPDATE render_jobs SET status = 'failed', completed_at = now(), error_message = $2 WHERE id = $1",
      [job.id, renderErrorMessage(error.message)],
    );
  }
}

export async function startWorker() {
  console.log(`Renderer ativo; saída em ${outputRoot}`);
  for (;;) {
    await tick().catch((error) => console.error(error));
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

const entrypoint = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : '';
if (import.meta.url === entrypoint) await startWorker();
