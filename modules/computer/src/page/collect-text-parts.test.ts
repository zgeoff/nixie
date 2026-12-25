import { expect, test } from 'bun:test';
import { CONTROL_CLOSE, CONTROL_OPEN } from '@heynixie/computer-wire';
import { collectTextParts } from './collect-text-parts.ts';

test.each([
  ['a short text', 'tide', ['tide']],
  ['an empty text', '', ['']],
  ['a line that ends late', 'tide\nmoon!!', ['tide\n', 'moon!!']],
  ['one long line', 'tidemoonsand', ['tidemoon', 'sand']],
  [
    'a control across the end',
    `tidemo${CONTROL_OPEN}E4${CONTROL_CLOSE}sand`,
    ['tidemo', `${CONTROL_OPEN}E4${CONTROL_CLOSE}sand`],
  ],
  ['a character of two halves across the end', 'tidemoo\u{1F30A}x', ['tidemoo', '\u{1F30A}x']],
])('it cuts %s', (_case, text, expected) => {
  expect(collectTextParts(text, 8)).toStrictEqual(expected);
});
