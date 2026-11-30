import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  materializeCandidatePhoto,
  materializeInstitutionLogo,
  materializeQuestionImages,
  materializeStudentPhoto,
  renderErrorMessage,
  validatePdf,
} from './worker.mjs';

test('guarda as linhas de erro e o fim da saída do ConTeXt', () => {
  const noise = 'carregando fontes e módulos\n'.repeat(400);
  const output = `${noise}tex error       > error on line 42 in file prova.tex: Undefined control sequence\n${noise}fim da saída`;
  const message = renderErrorMessage(output);
  assert.ok(message.length <= 4000);
  assert.match(message, /^tex error .*line 42/);
  assert.match(message, /fim da saída$/);
  assert.equal(renderErrorMessage('curto'), 'curto');
});

test('aceita um arquivo com assinatura PDF e conteúdo', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'caderno-pdf-'));
  const file = path.join(directory, 'prova.pdf');
  try {
    await writeFile(file, `%PDF-1.7\n${'0'.repeat(200)}`);
    assert.equal(await validatePdf(file), 209);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('rejeita saída que não seja um PDF', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'caderno-pdf-'));
  const file = path.join(directory, 'prova.pdf');
  try {
    await writeFile(file, `texto\n${'0'.repeat(200)}`);
    await assert.rejects(validatePdf(file), /não é um PDF válido/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('materializa o logotipo institucional somente na pasta do trabalho', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'caderno-logo-'));
  const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
  try {
    const snapshot = await materializeInstitutionLogo(
      {
        institution: {
          name: 'Escola Modelo',
          logoDataUrl: `data:image/png;base64,${png.toString('base64')}`,
        },
      },
      directory,
    );
    assert.equal(snapshot.institution.logoFileName, 'institution-logo.png');
    assert.equal(snapshot.institution.logoDataUrl, undefined);
    assert.deepEqual(
      await readFile(path.join(directory, 'institution-logo.png')),
      png,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('materializa a foto do aluno e descarta foto inválida sem falhar', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'caderno-photo-'));
  const jpeg = Buffer.from('ffd8ffe000104a464946ffd9', 'hex');
  try {
    const snapshot = await materializeStudentPhoto(
      {
        student: {
          name: 'Ana',
          selfieDataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
        },
      },
      directory,
    );
    assert.equal(snapshot.student.photoFileName, 'student-photo.jpg');
    assert.equal(snapshot.student.selfieDataUrl, undefined);
    assert.deepEqual(
      await readFile(path.join(directory, 'student-photo.jpg')),
      jpeg,
    );
    const invalid = await materializeStudentPhoto(
      {
        student: {
          name: 'Bruno',
          selfieDataUrl: `data:image/png;base64,${jpeg.toString('base64')}`,
        },
      },
      directory,
    );
    assert.equal(invalid.student.photoFileName, undefined);
    assert.equal(invalid.student.selfieDataUrl, undefined);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('materializa imagens dos enunciados somente na pasta do trabalho', async () => {
  const directory = await mkdtemp(
    path.join(tmpdir(), 'caderno-question-image-'),
  );
  const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
  try {
    const snapshot = await materializeQuestionImages(
      {
        sections: [
          {
            questions: [
              {
                statement: [
                  {
                    type: 'image',
                    dataUrl: `data:image/png;base64,${png.toString('base64')}`,
                    alt: 'Diagrama',
                  },
                ],
                alternatives: [],
                answer: {},
              },
            ],
          },
        ],
      },
      directory,
    );
    assert.equal(
      snapshot.sections[0].questions[0].statement[0].fileName,
      'question-image-1.png',
    );
    assert.deepEqual(
      await readFile(path.join(directory, 'question-image-1.png')),
      png,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

// A conversão usa o rsvg-convert do sistema (instalado na CI e no Docker).
const rsvgAvailable = !spawnSync('rsvg-convert', ['--version']).error;

test(
  'materializa SVG aprovado de estrutura química',
  { skip: !rsvgAvailable && 'rsvg-convert não instalado' },
  async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'caderno-structure-'));
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="160"><path d="M0 0"/></svg>';
    try {
      const snapshot = await materializeQuestionImages(
        {
          sections: [
            {
              questions: [
                {
                  statement: [
                    {
                      type: 'chemicalStructure',
                      smiles: 'CCO',
                      approved: true,
                      svgDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
                    },
                  ],
                  alternatives: [],
                  answer: {},
                },
              ],
            },
          ],
        },
        directory,
      );
      const block = snapshot.sections[0].questions[0].statement[0];
      assert.equal(block.fileName, 'chemical-structure-1.pdf');
      assert.equal(block.svgDataUrl, undefined);
      assert.match(
        await readFile(
          path.join(directory, 'chemical-structure-1.pdf'),
          'utf8',
        ),
        /^%PDF-/,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);

test('grava a foto do aluno só quando a prova pede a opção', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'caderno-photo-'));
  try {
    // PNG 1×1 válido.
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const base = {
      render: { showStudentPhoto: true },
      candidate: { name: 'Ana', photoDataUrl: png },
    };
    const done = await materializeCandidatePhoto(base, directory);
    assert.equal(done.candidate.photoFileName, 'student-photo.png');
    assert.equal(done.candidate.photoDataUrl, undefined);
    assert.ok(
      (await readFile(path.join(directory, 'student-photo.png'))).length > 0,
    );
    // Opção desligada: nada é gravado e a foto não segue no snapshot.
    const off = await materializeCandidatePhoto(
      { ...base, render: {} },
      directory,
    );
    assert.equal(off.candidate.photoFileName, undefined);
    assert.equal(off.candidate.photoDataUrl, undefined);
    // Foto inválida não impede a prova.
    const bad = await materializeCandidatePhoto(
      {
        ...base,
        candidate: { name: 'Ana', photoDataUrl: 'data:image/png;base64,AAAA' },
      },
      directory,
    );
    assert.equal(bad.candidate.photoFileName, undefined);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
