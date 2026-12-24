import { expect, test } from 'bun:test';
import { collectTextParts } from './collect-text-parts.ts';

test.each([
  ['keeps a short text whole', 'Sow beans.', 20, ['Sow beans.']],
  ['gives an empty text one empty part', '', 20, ['']],
  ['cuts at a line break when no paragraph ends', 'One two\nthree', 10, ['One two\n', 'three']],
  ['cuts at a space when no line ends', 'One two three', 10, ['One two ', 'three']],
  ['cuts a long word anywhere', 'abcdefghij', 4, ['abcd', 'efgh', 'ij']],
  ['counts the bytes of each character', 'ééé', 4, ['éé', 'é']],
  ['counts the escapes that JSON adds', '""""', 4, ['""', '""']],
  ['never cuts inside a character of 2 units', 'a😀😀', 6, ['a😀', '😀']],
])('it %s', (_what, text, budget, parts) => {
  expect(collectTextParts(text, budget)).toStrictEqual(parts);
});
