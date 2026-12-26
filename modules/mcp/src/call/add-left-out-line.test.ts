import { expect, test } from 'bun:test';
import { addLeftOutLine } from './add-left-out-line.ts';

test.each([
  ['the text alone when nothing was left out', 'Dug.', 0, 'Dug.'],
  ['one part', 'Dug.', 1, 'Dug.\n\n[nixie left out 1 part of the answer]'],
  ['three parts', 'Dug.', 3, 'Dug.\n\n[nixie left out 3 parts of the answer]'],
  ['the line alone when there is no text', '', 1, '[nixie left out 1 part of the answer]'],
])('it gives %s', (_name, text, count, whole) => {
  expect(addLeftOutLine(text, count)).toBe(whole);
});
