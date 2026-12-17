import { expect, test } from 'bun:test';
import { renderOutsideText } from './render-outside-text.ts';

test('it fences the text as an untrusted tool result', () => {
  expect(renderOutsideText('Water the ferns.')).toMatch(
    /^<tool-result source="untrusted" fence="(?<fence>[0-9a-f]{12})">\nWater the ferns\.\n<\/tool-result fence="\k<fence>">$/u,
  );
});

test('it gives each call a fresh fence', () => {
  const first = renderOutsideText('Water the ferns.');

  expect(renderOutsideText('Water the ferns.')).not.toBe(first);
});
