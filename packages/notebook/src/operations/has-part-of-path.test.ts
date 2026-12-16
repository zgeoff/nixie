import { expect, test } from 'bun:test';
import { hasPartOfPath } from './has-part-of-path.ts';

test.each([
  { name: 'no links', edges: [], start: 'a', end: 'b', expected: false },
  {
    name: 'a direct link',
    edges: [{ fromNoteID: 'a', toNoteID: 'b' }],
    start: 'a',
    end: 'b',
    expected: true,
  },
  {
    name: 'a link the other way',
    edges: [{ fromNoteID: 'b', toNoteID: 'a' }],
    start: 'a',
    end: 'b',
    expected: false,
  },
  {
    name: 'a chain of three links',
    edges: [
      { fromNoteID: 'a', toNoteID: 'b' },
      { fromNoteID: 'b', toNoteID: 'c' },
      { fromNoteID: 'c', toNoteID: 'd' },
    ],
    start: 'a',
    end: 'd',
    expected: true,
  },
  {
    name: 'a loop that never reaches the end',
    edges: [
      { fromNoteID: 'a', toNoteID: 'b' },
      { fromNoteID: 'b', toNoteID: 'a' },
    ],
    start: 'a',
    end: 'c',
    expected: false,
  },
])('it answers $expected for $name', (row) => {
  expect(hasPartOfPath(row.edges, row.start, row.end)).toBe(row.expected);
});
