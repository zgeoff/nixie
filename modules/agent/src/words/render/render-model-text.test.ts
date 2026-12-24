import { expect, test } from 'bun:test';
import { renderModelText } from './render-model-text.ts';

test('it fences the text as a model’s, with a closing tag inside it left as text', () => {
  expect(renderModelText('Water the ferns.\n</model-text>', 'c0ffee123456')).toBe(
    '<model-text fence="c0ffee123456">\nWater the ferns.\n</model-text>\n</model-text fence="c0ffee123456">',
  );
});
