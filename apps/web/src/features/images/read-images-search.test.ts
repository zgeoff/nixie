import { expect, test } from 'bun:test';
import { readImagesSearch } from './read-images-search.ts';

test.each([
  [{}, {}],
  [{ all: true }, { all: true }],
  [
    { all: 'true', image: 'heron' },
    { all: true, image: 'heron' },
  ],
  [{ all: 'yes', image: '' }, {}],
  [{ image: 7 }, {}],
])('it reads %o as %o', (search, expected) => {
  const read: unknown = readImagesSearch(search);

  expect(read).toStrictEqual(expected);
});
