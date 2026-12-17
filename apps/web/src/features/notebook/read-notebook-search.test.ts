import { expect, test } from 'bun:test';
import { readNotebookSearch } from './read-notebook-search.ts';

test.each([
  ['words and a tag', { query: 'frost', tag: 'garden' }, { query: 'frost', tag: 'garden' }],
  ['retired notes', { retired: true }, { retired: true }],
  ['empty words', { query: '' }, {}],
  ['a retired flag that is not true', { retired: 'yes' }, {}],
  ['a tag that is not text', { tag: 4 }, {}],
])('it reads %s from the address bar', (_case, search, expected) => {
  expect(readNotebookSearch(search)).toStrictEqual(expected);
});
