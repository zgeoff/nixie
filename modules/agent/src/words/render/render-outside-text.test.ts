import { expect, test } from 'bun:test';
import { renderOutsideText } from './render-outside-text.ts';

test('it fences the text as an untrusted tool result', () => {
  expect(renderOutsideText('Water the ferns.', 'c0ffee123456')).toBe(
    '<tool-result source="untrusted" fence="c0ffee123456">\nWater the ferns.\n</tool-result fence="c0ffee123456">',
  );
});
