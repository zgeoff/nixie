import { expect, test } from 'bun:test';
import { collectMergedRankings } from './collect-merged-rankings.ts';

test('it puts an item both rankings place first, with its keyword score and its similarity', () => {
  expect(
    collectMergedRankings(
      [
        { key: 'item-a', score: 2.1 },
        { key: 'item-b', score: 1.4 },
      ],
      [
        { key: 'item-c', similarity: 0.62 },
        { key: 'item-b', similarity: 0.55 },
      ],
    ),
  ).toStrictEqual([
    { key: 'item-b', score: 1.4, similarity: 0.55 },
    { key: 'item-a', score: 2.1 },
    { key: 'item-c', similarity: 0.62 },
  ]);
});

test('it keeps the keyword order when the vector ranking is empty', () => {
  expect(
    collectMergedRankings(
      [
        { key: 'item-a', score: 2.1 },
        { key: 'item-b', score: 1.4 },
      ],
      [],
    ),
  ).toStrictEqual([
    { key: 'item-a', score: 2.1 },
    { key: 'item-b', score: 1.4 },
  ]);
});

test('it keeps the vector order when the keyword ranking is empty', () => {
  expect(
    collectMergedRankings(
      [],
      [
        { key: 'item-c', similarity: 0.62 },
        { key: 'item-d', similarity: 0.41 },
      ],
    ),
  ).toStrictEqual([
    { key: 'item-c', similarity: 0.62 },
    { key: 'item-d', similarity: 0.41 },
  ]);
});

test('it orders by rank and not by score, since the two scores share no scale', () => {
  expect(
    collectMergedRankings([{ key: 'item-a', score: 9.5 }], [{ key: 'item-c', similarity: 0.31 }]),
  ).toStrictEqual([
    { key: 'item-a', score: 9.5 },
    { key: 'item-c', similarity: 0.31 },
  ]);
});
