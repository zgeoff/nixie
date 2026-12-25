import { expect, test } from 'bun:test';
import { pickMatchPassage } from './pick-match-passage.ts';

test.each([
  [
    'the earliest word of the query',
    `${'x'.repeat(80)} beans ${'y'.repeat(80)}`,
    'peas, beans',
    `…${'x'.repeat(49)} beans ${'y'.repeat(49)}…`,
  ],
  ['the start when it holds no word', 'z'.repeat(200), 'beans', `${'z'.repeat(100)}…`],
])('it shows the text around %s', (_what, text, query, passage) => {
  expect(pickMatchPassage(text, query)).toBe(passage);
});
