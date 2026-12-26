import { expect, test } from 'bun:test';
import { readNoteSearch, readNotebookSearch } from './read-notebook-search.ts';
import type { NoteSearch, NotebookSearch } from './types.ts';

test.each<[string, Record<string, unknown>, NotebookSearch]>([
  [
    'words and tags',
    { query: 'frost', tags: 'garden, beds' },
    { query: 'frost', tags: 'garden, beds' },
  ],
  ['both switches', { retired: true, private: true }, { retired: true, private: true }],
  ['empty words', { query: '', tags: '' }, {}],
  ['switches that are not true', { retired: 'yes', private: 1 }, {}],
  ['tags that are not text', { tags: 4 }, {}],
])(
  '#readNotebookSearch reads %s from the address bar',
  (_case, search, expected: NotebookSearch) => {
    expect(readNotebookSearch(search)).toStrictEqual(expected);
  },
);

test.each<[string, Record<string, unknown>, NoteSearch]>([
  ['a version and the switch', { version: 3, private: true }, { version: 3, private: true }],
  ['a version of 0', { version: 0 }, {}],
  ['half a version', { version: 2.5 }, {}],
  ['a version in words', { version: 'two' }, {}],
  ['a version too large to hold', { version: 2 ** 53 }, {}],
])('#readNoteSearch reads %s from the address bar', (_case, search, expected) => {
  expect(readNoteSearch(search)).toStrictEqual(expected);
});
