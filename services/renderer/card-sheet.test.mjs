import assert from 'node:assert/strict';
import test from 'node:test';
import { renderCardSheet, correctLabelsFor } from './card-sheet.mjs';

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

function snapshot(template, questions, extra = {}) {
  return {
    schemaVersion: '1.0',
    institution: { name: 'Escola Exemplo' },
    assessment: { title: 'Prova de teste', grade: '9º ano' },
    version: { code: 'A', qrFileName: 'assessment-qr.png' },
    candidate: { name: '' },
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
  const source = renderCardSheet(snapshot('certo-errado-10-v1', questions));
  // Duas metades: uma para o aluno, outra para o gabarito.
  assert.equal(source.match(/QUADRO DE RESPOSTAS/g).length, 1);
  assert.equal(source.match(/GABARITO DO PROFESSOR/g).length, 1);
  assert.equal(source.match(/Cartão-resposta do aluno/g).length, 1);
  // Esferas pintadas: uma por questão (C ou E), só na metade do gabarito.
  const filled = source.match(/fill fullcircle/g) ?? [];
  assert.equal(filled.length, 10);
  // A metade do aluno mantém QR; a do gabarito reserva o espaço sem QR.
  assert.equal(source.match(/externalfigure\[assessment-qr\.png\]/g).length, 1);
  assert.match(source, /\\hbox to 30mm\{\}/);
  assert.match(source, /\\setuppapersize\[A4\]\[A4\]/);
  assert.match(source, /\\setupbodyfont\[plex,10pt\]/);
  assert.match(source, /\\starttext[\s\S]*\\stoptext/);
});

test('folha dupla funciona com o modelo A–E de 30 questões em três blocos', () => {
  const questions = Array.from({ length: 30 }, (_, index) =>
    question(index + 1, 'alt-d'),
  );
  const source = renderCardSheet(
    snapshot('compacto-30-v1', questions, { fontSize: 11 }),
  );
  assert.equal(source.match(/fill fullcircle/g).length, 30);
  assert.match(source, /\\setupbodyfont\[plex,11pt\]/);
});

test('folha dupla recusa modelos que não são compactos', () => {
  const questions = [question(1, 'alt-a', 2)];
  assert.throws(
    () => renderCardSheet(snapshot('basicexam-v1', questions)),
    /somente nos modelos compactos/,
  );
});

test('folha dupla recusa fonte fora da lista permitida', () => {
  const questions = [question(1, 'alt-a', 2)];
  const source = renderCardSheet(
    snapshot('certo-errado-10-v1', questions, { font: 'fonte-inexistente' }),
  );
  assert.match(source, /\\setupbodyfont\[plex,10pt\]/);
});
