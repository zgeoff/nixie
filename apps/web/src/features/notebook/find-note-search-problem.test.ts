import { expect, test } from 'bun:test';
import { findNoteSearchProblem } from './find-note-search-problem.ts';

test.each([
  ['a search nixie takes', 'x'.repeat(500), ['garden'], null],
  ['words that are too long', 'x'.repeat(501), [], 'Search words can be at most 500 characters.'],
  [
    'too many tags',
    '',
    Array.from({ length: 11 }, (_unused, index) => `t${String(index)}`),
    'Search by at most 10 tags.',
  ],
  ['a tag that is too long', '', ['x'.repeat(41)], 'A tag can be at most 40 characters.'],
])('it says what is wrong with %s', (_case, query, tags, expected) => {
  expect(findNoteSearchProblem(query, tags)).toBe(expected);
});
