import { expect, test } from 'bun:test';
import { createVectorIndex, toStoredVector } from './create-vector-index.ts';

function setupTest() {
  const modelWidth = 384;

  // A unit vector spread over 16 dimensions of each block, as a model spreads meaning.
  const toBlockVector = (...blocks: number[]): Int8Array => {
    const vector = new Float32Array(modelWidth);

    for (const block of blocks) {
      vector.fill(1, block * 16, block * 16 + 16);
    }

    return toStoredVector(vector);
  };

  return { index: createVectorIndex(), toBlockVector };
}

test('it ranks entries by their similarity to the query, leaving out those below the floor', () => {
  const ctx = setupTest();

  ctx.index.set('item-leeds', [ctx.toBlockVector(0, 1)]);
  ctx.index.set('item-sister', [ctx.toBlockVector(0)]);
  ctx.index.set('item-boiler', [ctx.toBlockVector(2)]);

  const matches = ctx.index.readMatches(ctx.toBlockVector(0, 1), { limit: 5, minSimilarity: 0.5 });

  expect(matches).toStrictEqual([
    { key: 'item-leeds', similarity: expect.toBeWithin(0.98, 1.02) },
    { key: 'item-sister', similarity: expect.toBeWithin(0.69, 0.73) },
  ]);
});

test('it keeps only the limit of best matches', () => {
  const ctx = setupTest();

  ctx.index.set('item-sister', [ctx.toBlockVector(0)]);
  ctx.index.set('item-cousin', [ctx.toBlockVector(0, 1)]);

  const matches = ctx.index.readMatches(ctx.toBlockVector(0), { limit: 1, minSimilarity: 0 });

  expect(matches).toStrictEqual([
    { key: 'item-sister', similarity: expect.toBeWithin(0.98, 1.02) },
  ]);
});

test('it scores an entry by the best of its chunks, and drops a removed entry', () => {
  const ctx = setupTest();

  ctx.index.set('item-long', [ctx.toBlockVector(0), ctx.toBlockVector(1), ctx.toBlockVector(2)]);
  ctx.index.set('item-gone', [ctx.toBlockVector(2)]);
  ctx.index.remove('item-gone');

  const matches = ctx.index.readMatches(ctx.toBlockVector(2), { limit: 5, minSimilarity: 0.9 });

  expect(matches).toStrictEqual([{ key: 'item-long', similarity: expect.toBeWithin(0.98, 1.02) }]);
});

test('it stores the first 256 numbers of a vector as small integers', () => {
  const stored = toStoredVector(new Float32Array(384).fill(1));

  expect(stored).toHaveLength(256);
  expect(stored.every((value) => value === Math.round((1 / 16 / 0.3) * 127))).toBe(true);
});

test('it pads a vector narrower than 256 numbers with zeros', () => {
  const stored = toStoredVector(new Float32Array(64).fill(1));

  expect({
    length: stored.length,
    tail: stored.subarray(64).every((value) => value === 0),
  }).toStrictEqual({
    length: 256,
    tail: true,
  });
});
