import { expect, test } from 'bun:test';
import { buildItemSearch } from './build-item-search';

test('it builds nothing for an item with no scores', () => {
  expect(buildItemSearch(undefined)).toBeUndefined();
});

test.each([
  { title: 'a keyword score', scores: { score: 2 }, mode: 'keyword' },
  { title: 'a similarity', scores: { similarity: 0.7 }, mode: 'vector' },
  { title: 'both', scores: { score: 2, similarity: 0.7 }, mode: 'hybrid' },
])('it builds the $mode mode for an item that holds $title', (row) => {
  expect(buildItemSearch(row.scores)).toStrictEqual({ mode: row.mode });
});

test('it keeps the fallback that ran', () => {
  expect(buildItemSearch({ score: 2 }, 'encoder-failed')).toStrictEqual({
    mode: 'keyword',
    fallback: 'encoder-failed',
  });
});
