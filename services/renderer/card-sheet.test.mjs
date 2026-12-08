import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import {
  cardSheetPlan,
  correctLabelsFor,
  renderCardSheetPdf,
} from './card-sheet.mjs';

function question(number, correctKey, labelsCount = 5) {
  const keys = ['alt-a', 'alt-b', 'alt-c', 'alt-d', 'alt-e'].slice(
    0,
    labelsCount,
  );
  return {
    number,
    type: labelsCount === 2 ? 'true_false' : 'multiple_choice',
    statement: [{ type: 'text', text: `Questão ${number}` }],
    alternatives: keys.map((stableKey) => ({ stableKey, content: [] })),
    answer: { correctStableKeys: [correctKey] },
  };
}

function snapshot(template, questions, extra = {}, candidate = 'Aluno Teste') {
  return {
    schemaVersion: '1.0',
    institution: { name: 'Escola Exemplo' },
    assessment: { title: 'Prova de teste', grade: '9º ano' },
    version: { code: 'A', qrFileName: 'assessment-qr.png' },
    candidate: { name: candidate },
    sections: [{ title: '', subject: 'Ciências', columns: 1, questions }],
    questions,
    render: { template, font: 'plex', fontSize: 10, mode: 'student', ...extra },
  };
}

test('correctLabelsFor mapeia a alternativa correta para o rótulo do modelo', () => {
  const questions = [question(1, 'alt-c'), question(2, 'alt-e')];
  assert.deepEqual(correctLabelsFor(questions, ['A', 'B', 'C', 'D', 'E']), [
    'C',
    'E',
  ]);
  assert.deepEqual(correctLabelsFor([question(1, 'alt-b', 2)], ['C', 'E']), [
    'E',
  ]);
});

test('correctLabelsFor recusa questão sem alternativa correta', () => {
  assert.throws(
    () =>
      correctLabelsFor(
        [{ alternatives: [{ stableKey: 'alt-a' }], answer: {} }],
        ['A'],
      ),
    /não tem alternativa correta/,
  );
});

test('folha dupla: cartão do aluno em cima e gabarito pintado embaixo', () => {
  const questions = Array.from({ length: 10 }, (_, index) =>
    question(index + 1, index % 2 ? 'alt-b' : 'alt-a', 2),
  );
  const plan = cardSheetPlan(snapshot('certo-errado-10-v1', questions));
  const [student, answerKey] = plan.halves;
  // Metade do aluno: todas as esferas vazias, com QR. Metade do gabarito:
  // uma esfera pintada por questão, na letra correta, e sem QR.
  assert.equal(student.circles.filter((c) => c.filled).length, 0);
  assert.equal(student.circles.length, 20);
  assert.ok(student.qr);
  const filled = answerKey.circles.filter((c) => c.filled);
  assert.equal(filled.length, 10);
  assert.equal(answerKey.qr, null);
  assert.ok(
    plan.halves[0].texts.some((t) => t.text.includes('QUADRO DE RESPOSTAS')),
  );
  assert.ok(answerKey.texts.some((t) => t.text === 'GABARITO DO PROFESSOR'));
});

test('cada esfera pintada corresponde à letra correta de sua questão', () => {
  const questions = [question(1, 'alt-b', 2), question(2, 'alt-a', 2)];
  const plan = cardSheetPlan(snapshot('certo-errado-10-v1', questions));
  // As esferas saem por linha: C e E de cada questão, nessa ordem. A questão 1
  // tem gabarito E (índice 1) e a questão 2, C (índice 2).
  const circles = plan.halves[1].circles;
  const pintadas = circles
    .map((c, index) => (c.filled ? index : -1))
    .filter((index) => index >= 0);
  assert.deepEqual(pintadas, [1, 2]);
  assert.equal(circles[1].letter, null);
  assert.equal(circles[0].letter, 'C');
});

test('folha dupla A–E de 30 questões usa as 30 linhas do cartão', () => {
  const questions = Array.from({ length: 30 }, (_, index) =>
    question(index + 1, 'alt-d'),
  );
  const plan = cardSheetPlan(snapshot('compacto-30-v1', questions));
  assert.equal(plan.halves[1].circles.filter((c) => c.filled).length, 30);
  assert.equal(plan.halves[0].circles.length, 30 * 5);
});

test('folha dupla recusa modelos que não são compactos', () => {
  const questions = [question(1, 'alt-a', 2)];
  assert.throws(
    () => cardSheetPlan(snapshot('basicexam-v1', questions)),
    /somente nos modelos compactos/,
  );
});

test('renderCardSheetPdf gera uma página A4 com o cartão e o gabarito', async () => {
  const questions = Array.from({ length: 10 }, (_, index) =>
    question(index + 1, index % 2 ? 'alt-b' : 'alt-a', 2),
  );
  const bytes = await renderCardSheetPdf(
    snapshot('certo-errado-10-v1', questions),
  );
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  const { width, height } = pdf.getPage(0).getSize();
  assert.ok(Math.abs(width - (210 * 72) / 25.4) < 0.5);
  assert.ok(Math.abs(height - (297 * 72) / 25.4) < 0.5);
});

test('folha de dois alunos: duas metades de aluno, com QR e sem gabarito', async () => {
  const { studentPairPlan } = await import('./card-sheet.mjs');
  const questions = Array.from({ length: 10 }, (_, index) =>
    question(index + 1, 'alt-a', 2),
  );
  const first = snapshot('certo-errado-10-v1', questions, {}, 'Ana Souza');
  const second = snapshot('certo-errado-10-v1', questions, {}, 'Bruno Lima');
  const plan = studentPairPlan(first, second);
  assert.equal(plan.halves.length, 2);
  assert.ok(plan.halves.every((half) => half.qr));
  assert.ok(plan.halves.every((half) => half.circles.every((c) => !c.filled)));
  assert.ok(plan.halves[0].texts.some((t) => t.text === 'Aluno(a): Ana Souza'));
  assert.ok(
    plan.halves[1].texts.some((t) => t.text === 'Aluno(a): Bruno Lima'),
  );
});

test('folha com um cartão só (turma ímpar): uma metade, com QR, e PDF válido', async () => {
  const { studentPairPlan, renderStudentPairPdf } = await import(
    './card-sheet.mjs'
  );
  const questions = Array.from({ length: 10 }, (_, index) =>
    question(index + 1, 'alt-a', 2),
  );
  const only = snapshot('certo-errado-10-v1', questions, {}, 'Carla Dias');
  const plan = studentPairPlan(only, null);
  assert.equal(plan.halves.length, 1);
  assert.ok(plan.halves[0].qr);
  assert.ok(
    plan.halves[0].texts.some((t) => t.text === 'Aluno(a): Carla Dias'),
  );
  const pdf = await PDFDocument.load(await renderStudentPairPdf(only, null));
  assert.equal(pdf.getPageCount(), 1);
});
