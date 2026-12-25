import { expect, test } from 'bun:test';
import { splitChunks } from './split-chunks.ts';

test.each([
  [0, []],
  [1, [1]],
  [500, [500]],
  [1001, [500, 500, 1]],
])('it splits %p items into chunks of at most 500', (count, sizes) => {
  const chunks = splitChunks(Array.from({ length: count }, (_, index) => index));

  expect(chunks.map((chunk) => chunk.length)).toStrictEqual(sizes);
});
