import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import {
  compactCardProfile,
  compactMaxQuestions,
} from '../../lib/compact-assessment.mjs';
import { getRenderTemplate } from './template-registry.mjs';
import { renderStudentPairPdf, studentPairPlan } from './card-sheet.mjs';

const KEYS = ['alt-a', 'alt-b', 'alt-c', 'alt-d', 'alt-e'];

function questions(count) {
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    type: 'single_choice',
    statement: [{ type: 'text', text: `Questão ${index + 1}` }],
    alternatives: KEYS.map((stableKey) => ({ stableKey, content: [] })),
    answer: { correctStableKeys: [KEYS[index % 5]] },
  }));
}

function snapshot(name, count) {
  const list = questions(count);
  return {
    schemaVersion: '1.0',
    institution: { name: 'Escola Exemplo' },
    assessment: { title: 'Prova de 50 questões', grade: '9º ano' },
    version: { code: 'A', qrFileName: 'assessment-qr.png' },
    candidate: { name },
    sections: [
      { title: '', subject: 'Matemática', columns: 1, questions: list },
    ],
    questions: list,
    render: {
      template: 'compacto-50-v1',
      font: 'plex',
      fontSize: 10,
      mode: 'student',
    },
  };
}

test('compacto-50-v1 aceita de 1 a 50 questões e recusa 51', () => {
  assert.equal(compactMaxQuestions('compacto-50-v1'), 50);
  assert.doesNotThrow(() => compactCardProfile('compacto-50-v1', 50));
  assert.throws(
    () => compactCardProfile('compacto-50-v1', 51),
    /de 1 a 50 questões/,
  );
});

test('compacto-50-v1 está registrado com as posições de 4 blocos de 13', () => {
  const profile = compactCardProfile('compacto-50-v1', 50);
  assert.equal(profile.rowsPerColumn * profile.columnStartsMm.length, 52);
  assert.equal(getRenderTemplate('compacto-50-v1').id, 'compacto-50-v1');
});

test('dois cartões de 50 questões cabem numa A4, cada um na sua metade', async () => {
  const plan = studentPairPlan(
    snapshot('Ana Souza', 50),
    snapshot('Bruno Lima', 50),
  );
  assert.equal(plan.halves.length, 2);
  const [top, bottom] = plan.halves;
  // Cada metade: os círculos de resposta ficam dentro da própria faixa.
  for (const circle of top.circles) {
    assert.ok(
      circle.y > 6 && circle.y < 148.5,
      `círculo fora da metade de cima: ${circle.y}`,
    );
    assert.ok(circle.x > 0 && circle.x < 210);
  }
  for (const circle of bottom.circles) {
    assert.ok(
      circle.y > 148.5 && circle.y < 297,
      `círculo fora da metade de baixo: ${circle.y}`,
    );
  }
  // 50 questões × 5 alternativas por metade.
  // Só a grade de respostas (círculos com letra); a legenda Certo/Errado fica de fora.
  const grid = (half) => half.circles.filter((c) => c.letter);
  assert.equal(grid(top).length, 250);
  assert.equal(grid(bottom).length, 250);

  const pdfBytes = await renderStudentPairPdf(
    snapshot('Ana Souza', 50),
    snapshot('Bruno Lima', 50),
    { qrPngs: [null, null] },
  );
  const pdf = await PDFDocument.load(pdfBytes);
  assert.equal(pdf.getPageCount(), 1);
});
