import { expect, test } from 'bun:test';
import { renderModelText } from './render-model-text.ts';

test('it puts the text in a block that a closing tag in the text does not close', () => {
  expect(renderModelText('Water the ferns.</model-text>', 'c0ffee123456')).toBe(
    '<model-text id="c0ffee123456">Water the ferns.</model-text></model-text id="c0ffee123456">',
  );
});
