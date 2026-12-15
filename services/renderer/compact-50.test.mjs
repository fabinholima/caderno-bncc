import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compactCardProfile,
  compactMaxQuestions,
} from '../../lib/compact-assessment.mjs';
import { getRenderTemplate } from './template-registry.mjs';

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
