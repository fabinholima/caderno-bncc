import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isRenderFontId,
  renderFontIds,
  DEFAULT_RENDER_FONT,
} from './render-templates.mjs';

test('catálogo de fontes inclui as novas famílias testadas no ConTeXt', () => {
  for (const id of ['dejavu', 'termes', 'pagella', 'adventor', 'latinmodern'])
    assert.ok(isRenderFontId(id), id);
  assert.equal(DEFAULT_RENDER_FONT, 'plex');
  assert.equal(new Set(renderFontIds).size, renderFontIds.length);
});

test('fontes fora do catálogo continuam recusadas', () => {
  assert.equal(isRenderFontId('lucida'), false);
  assert.equal(isRenderFontId('comic-sans'), false);
});
