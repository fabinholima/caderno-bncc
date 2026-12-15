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

// Esferas da grade de respostas (a legenda do cartão não tem letra).
const gridCircles = (half) => half.circles.filter((c) => c.letter);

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

test('folha dupla: dois cartões de aluno, sem esferas pintadas', () => {
  const questions = Array.from({ length: 10 }, (_, index) =>
    question(index + 1, index % 2 ? 'alt-b' : 'alt-a', 2),
  );
  const plan = cardSheetPlan(snapshot('certo-errado-10-v1', questions));
  assert.equal(plan.halves.length, 2);
  for (const half of plan.halves) {
    // Esferas da grade têm letra; a legenda tem uma esfera cheia (certo).
    assert.equal(gridCircles(half).length, 20);
    assert.equal(gridCircles(half).filter((c) => c.filled).length, 0);
    assert.ok(half.texts.some((t) => t.text.startsWith('CARTÃO-RESPOSTA')));
    assert.ok(!half.texts.some((t) => t.text === 'GABARITO DO PROFESSOR'));
  }
  // As duas metades têm caixa de QR; a imagem só é desenhada onde houver PNG.
  assert.ok(plan.halves.every((half) => half.qr));
});

test('folha dupla A–E de 30 questões usa as 30 linhas do cartão', () => {
  const questions = Array.from({ length: 30 }, (_, index) =>
    question(index + 1, 'alt-d'),
  );
  const plan = cardSheetPlan(snapshot('compacto-30-v1', questions));
  assert.equal(gridCircles(plan.halves[1]).filter((c) => c.filled).length, 0);
  assert.equal(gridCircles(plan.halves[1]).length, 30 * 5);
  assert.equal(gridCircles(plan.halves[0]).length, 30 * 5);
});

test('folha dupla recusa modelos que não são compactos', () => {
  const questions = [question(1, 'alt-a', 2)];
  assert.throws(
    () => cardSheetPlan(snapshot('basicexam-v1', questions)),
    /somente nos modelos compactos/,
  );
});

test('renderCardSheetPdf gera uma página A4 com dois cartões de alunos', async () => {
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
  assert.ok(
    plan.halves.every((half) => gridCircles(half).every((c) => !c.filled)),
  );
  assert.ok(plan.halves[0].texts.some((t) => t.text === 'ANA SOUZA'));
  assert.ok(plan.halves[1].texts.some((t) => t.text === 'BRUNO LIMA'));
});

test('folha com um cartão só (turma ímpar): uma metade, com QR, e PDF válido', async () => {
  const { studentPairPlan, renderStudentPairPdf } =
    await import('./card-sheet.mjs');
  const questions = Array.from({ length: 10 }, (_, index) =>
    question(index + 1, 'alt-a', 2),
  );
  const only = snapshot('certo-errado-10-v1', questions, {}, 'Carla Dias');
  const plan = studentPairPlan(only, null);
  assert.equal(plan.halves.length, 1);
  assert.ok(plan.halves[0].qr);
  assert.ok(plan.halves[0].texts.some((t) => t.text === 'CARLA DIAS'));
  const pdf = await PDFDocument.load(await renderStudentPairPdf(only, null));
  assert.equal(pdf.getPageCount(), 1);
});
