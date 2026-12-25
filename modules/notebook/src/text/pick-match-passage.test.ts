import { expect, test } from 'bun:test';
import { pickMatchPassage } from './pick-match-passage.ts';

test.each([
  [
    'a word of the query',
    `${'x'.repeat(80)} beans ${'y'.repeat(80)}`,
    'peas, beans',
    `…${'x'.repeat(49)} beans ${'y'.repeat(49)}…`,
  ],
  [
    'the longest word, past a short one inside another word',
    `This ${'x'.repeat(80)} deposit ${'y'.repeat(80)}`,
    'where is the deposit',
    `…${'x'.repeat(49)} deposit ${'y'.repeat(49)}…`,
  ],
  [
    'the earliest of two words as long',
    `peas ${'x'.repeat(80)} bean`,
    'bean peas',
    `peas ${'x'.repeat(49)}…`,
  ],
  ['the start when it holds no word', 'z'.repeat(200), 'beans', `${'z'.repeat(100)}…`],
])('it shows the text around %s', (_what, text, query, passage) => {
  expect(pickMatchPassage(text, query)).toBe(passage);
});
