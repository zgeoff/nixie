import { expect, test } from 'bun:test';
import { readFilesSearch } from './read-files-search.ts';
import type { FilesSearch } from './types.ts';

test.each<[Record<string, unknown>, FilesSearch]>([
  [{ kind: 'image' }, { kind: 'image' }],
  [{ kind: 'other', page: 2 }, { kind: 'other' }],
  [{ kind: 'video' }, {}],
  [{ kind: ['image'] }, {}],
  [{}, {}],
])('it reads the filter of %o as %o', (search, expected) => {
  expect(readFilesSearch(search)).toStrictEqual(expected);
});
