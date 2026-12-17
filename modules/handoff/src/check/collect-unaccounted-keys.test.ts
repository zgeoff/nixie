import { expect, test } from 'bun:test';
import { collectUnaccountedKeys } from './collect-unaccounted-keys';

test.each([
  { name: 'an erasure that started after the record', erasureSequence: 9, unaccounted: [] },
  { name: 'an erasure that started before the record', erasureSequence: 3, unaccounted: [5] },
])('it accounts for a gone key in an erased thread only after $name', (row) => {
  const unaccounted = collectUnaccountedKeys(
    [{ sequence: 5, keyID: 'key-a', thread: 'thread-d' }],
    new Set(),
    [
      {
        sequence: row.erasureSequence,
        coverage: { keyIDs: new Set(), families: [], threads: new Set(['thread-d']) },
      },
    ],
  );

  expect(unaccounted.map((gone) => gone.sequence)).toStrictEqual([...row.unaccounted]);
});

test('it accounts for a gone key whose record an expiry removed', () => {
  const unaccounted = collectUnaccountedKeys(
    [{ sequence: 5, keyID: 'key-a', thread: null }],
    new Set([5]),
    [],
  );

  expect(unaccounted).toStrictEqual([]);
});

test('it leaves a gone key that no erasure names', () => {
  const unaccounted = collectUnaccountedKeys(
    [{ sequence: 5, keyID: 'key-a', thread: 'thread-y' }],
    new Set(),
    [
      {
        sequence: 9,
        coverage: { keyIDs: new Set(['key-b']), families: [], threads: new Set(['thread-d']) },
      },
    ],
  );

  expect(unaccounted).toStrictEqual([{ sequence: 5, keyID: 'key-a', thread: 'thread-y' }]);
});
