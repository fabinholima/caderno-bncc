import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compactCardProfile,
  compactMaxQuestions,
} from '../../lib/compact-assessment.mjs';
import { assertAssessmentQuestionStyle } from '../../lib/render-templates.mjs';
import { compactAnswerCard } from './templates/compacto-10-v1.mjs';

test('cartão de 30 questões tem três blocos de 10 linhas dentro da largura e altura', () => {
  const profile = compactCardProfile('compacto-30-v1', 30);
  assert.equal(compactMaxQuestions('compacto-30-v1'), 30);
  assert.equal(profile.rowsPerColumn * profile.columnStartsMm.length, 30);
  assert.equal(profile.labels.length, 5);
  // Último bloco e última linha cabem no quadro, com a esfera inteira.
  const lastColumnRight =
    profile.columnStartsMm.at(-1) +
    4 * profile.columnSpacingMm +
    profile.radiusMm;
  const lastRowBottom =
    profile.firstRowMm +
    (profile.rowsPerColumn - 1) * profile.rowSpacingMm +
    profile.radiusMm;
  assert.ok(lastColumnRight < profile.widthMm);
  assert.ok(lastRowBottom < profile.heightMm);
  // Esferas vizinhas na vertical não podem se tocar.
  assert.ok(profile.rowSpacingMm > 2 * profile.radiusMm);
});

test('limites: 30 questões aceitas, 31 recusadas; 10 continua valendo para o modelo de 10', () => {
  assert.doesNotThrow(() => compactCardProfile('compacto-30-v1', 30));
  assert.throws(
    () => compactCardProfile('compacto-30-v1', 31),
    /1 a 30 questões/,
  );
  assert.throws(
    () => compactCardProfile('compacto-10-v1', 11),
    /1 a 10 questões/,
  );
  assert.throws(
    () =>
      assertAssessmentQuestionStyle(
        Array(31).fill({ type: 'single_choice' }),
        'compacto-30-v1',
      ),
    /1 a 30 questões/,
  );
  assert.doesNotThrow(() =>
    assertAssessmentQuestionStyle(
      Array(30).fill({ type: 'single_choice' }),
      'compacto-30-v1',
    ),
  );
  assert.throws(
    () =>
      assertAssessmentQuestionStyle(
        [{ type: 'multiple_choice' }],
        'compacto-30-v1',
      ),
    /resposta única/,
  );
});

test('desenho do cartão de 30 questões escreve os números 01 a 30', () => {
  const profile = compactCardProfile('compacto-30-v1', 30);
  const card = compactAnswerCard(profile, 'assessment-qr.png');
  for (let number = 1; number <= 30; number++) {
    assert.ok(
      card.includes(
        `{\\switchtobodyfont[8pt]${String(number).padStart(2, '0')}}`,
      ),
      `falta a questão ${number}`,
    );
  }
  assert.ok(!card.includes('{\\switchtobodyfont[8pt]31}'));
  // Uma esfera por opção e por questão: 30 × 5 círculos.
  assert.equal(card.match(/draw fullcircle/g).length, 150);
});
