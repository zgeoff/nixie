import { expect, test } from 'bun:test';
import { buildMockSnapshotMark } from '../test-utils/build-mock-snapshot-mark.ts';
import type { Snapshot } from '../types.ts';
import { pickPair } from './pick-pair.ts';

function setupTest() {
  return {
    // A snapshot of a publish number and a position of the log. The second line of history starts at
    // position 30, when it has one.
    buildSnapshot: (
      snapshotID: string,
      publish: number,
      logSeq: number,
      hasSecondLine = false,
    ): Snapshot => ({
      snapshotID,
      shippedAtMs: 1000,
      paths: [],
      isUnfinished: false,
      mark: buildMockSnapshotMark({
        publish,
        logSeq,
        copyID: `copy at ${String(logSeq)}`,
        lines: [
          { lineID: 'first', fromSeq: 0 },
          ...(hasSecondLine ? [{ lineID: 'second', fromSeq: 30 }] : []),
        ],
      }),
    }),
    pick: (
      keys: readonly Snapshot[],
      data: readonly Snapshot[],
      dataSnapshotID: string | null = null,
    ) => {
      const picked = pickPair(keys, data, dataSnapshotID);

      return picked.kind === 'picked'
        ? [picked.keys.snapshotID, picked.data.snapshotID]
        : [picked.reason, picked.detail];
    },
  };
}

test('it picks the newest keys with the data of the same number', () => {
  const ctx = setupTest();

  const picked = ctx.pick(
    [ctx.buildSnapshot('k1', 1, 10), ctx.buildSnapshot('k2', 2, 20)],
    [ctx.buildSnapshot('d2', 2, 20), ctx.buildSnapshot('d1', 1, 10)],
  );

  expect(picked).toStrictEqual(['k2', 'd2']);
});

test('it never pairs the newest keys with data of another copy, though the numbers are the same', () => {
  const ctx = setupTest();
  const picked = ctx.pick([ctx.buildSnapshot('k2', 2, 20)], [ctx.buildSnapshot('d2', 2, 15)]);

  expect(picked).toStrictEqual([
    'no-data-of-publish',
    'no data has the number of the newest keys, 2; no data fits them',
  ]);
});

test('it refuses named data when the legacy publish number belongs to a different copy', () => {
  const ctx = setupTest();
  const picked = ctx.pick([ctx.buildSnapshot('k2', 2, 20)], [ctx.buildSnapshot('d2', 2, 15)], 'd2');

  expect(picked).toStrictEqual([
    'no-data-of-publish',
    'the data and keys with that number identify different copies',
  ]);
});

test('it takes the original legacy keys when they still exist', () => {
  const ctx = setupTest();

  const picked = ctx.pick(
    [ctx.buildSnapshot('k1', 1, 10), ctx.buildSnapshot('k2', 2, 20)],
    [ctx.buildSnapshot('d1', 1, 10)],
    'd1',
  );

  expect(picked).toStrictEqual(['k1', 'd1']);
});

test('it takes older data that you name', () => {
  const ctx = setupTest();

  const picked = ctx.pick(
    [ctx.buildSnapshot('k2', 2, 20)],
    [ctx.buildSnapshot('d2', 2, 20), ctx.buildSnapshot('d1', 1, 10)],
    'd1',
  );

  expect(picked).toStrictEqual(['k2', 'd1']);
});

test.each([
  [
    'when it has the number of the newest keys',
    null,
    'no-data-of-publish',
    'no data has the number of the newest keys, 2; the newest data that they fit is --data-snapshot d1',
  ],
  [
    'when you name it',
    'd2',
    'no-such-data-snapshot',
    'the data repository holds no finished backup with the whole ID d2; the newest data that they fit is --data-snapshot d1',
  ],
])('it never picks unfinished data, %s', (_when, dataSnapshotID, reason, detail) => {
  const ctx = setupTest();

  const picked = ctx.pick(
    [ctx.buildSnapshot('k2', 2, 20)],
    [{ ...ctx.buildSnapshot('d2', 2, 20), isUnfinished: true }, ctx.buildSnapshot('d1', 1, 10)],
    dataSnapshotID,
  );

  expect(picked).toStrictEqual([reason, detail]);
});

test('it refuses to open new data with another copy even on the same line', () => {
  const ctx = setupTest();
  const data = { ...ctx.buildSnapshot('d1', 1, 10), mark: buildMockSnapshotMark({ paired: true }) };

  const later = {
    ...ctx.buildSnapshot('k2', 2, 20),
    mark: buildMockSnapshotMark({ paired: true, publish: 2 }),
  };

  const picked = ctx.pick([later, ctx.buildSnapshot('legacy', 3, 300)], [data], 'd1');

  expect(picked[0]).toBe('no-data-of-publish');
});

test('it opens an older legacy copy with the last compatible legacy keys after an upgrade', () => {
  const ctx = setupTest();

  const current = {
    ...ctx.buildSnapshot('k3', 3, 30),
    mark: buildMockSnapshotMark({ paired: true, publish: 3 }),
  };

  const picked = ctx.pick(
    [current, ctx.buildSnapshot('k2', 2, 20)],
    [ctx.buildSnapshot('d1', 1, 10)],
    'd1',
  );

  expect(picked).toStrictEqual(['k2', 'd1']);
});

test('it refuses with no keys', () => {
  const ctx = setupTest();
  const picked = ctx.pick([], [ctx.buildSnapshot('d1', 1, 10)]);

  expect(picked).toStrictEqual(['no-key-snapshot', 'the key repository holds no keys']);
});

test('it refuses with duplicate-publish when 2 data snapshots hold the key publish number', () => {
  const ctx = setupTest();

  const picked = ctx.pick(
    [ctx.buildSnapshot('k2', 2, 20)],
    [ctx.buildSnapshot('d2', 2, 20), ctx.buildSnapshot('d3', 2, 20)],
  );

  expect(picked).toStrictEqual([
    'duplicate-publish',
    'data snapshots d2 and d3 both have the number 2; name one with --data-snapshot',
  ]);
});

test('it names the data snapshot with the highest publish number that the keys fit when none has the number of the keys', () => {
  const ctx = setupTest();

  const picked = ctx.pick(
    [ctx.buildSnapshot('k5', 5, 50, true)],
    [
      ctx.buildSnapshot('d1', 1, 10),
      ctx.buildSnapshot('d2', 2, 20),

      // from the line that a restore left
      ctx.buildSnapshot('d3', 3, 40),
    ],
  );

  expect(picked).toStrictEqual([
    'no-data-of-publish',
    'no data has the number of the newest keys, 5; the newest data that they fit is --data-snapshot d2',
  ]);
});

test.each([
  [
    'other-line',
    "the newest keys don't fit d3; the newest data that they fit is --data-snapshot d2",
    'd3',
  ],
  [
    'keys-older',
    "the newest keys don't fit d6; the newest data that they fit is --data-snapshot d2",
    'd6',
  ],
  [
    'no-such-data-snapshot',
    'the data repository holds no finished backup with the whole ID d9; the newest data that they fit is --data-snapshot d2',
    'd9',
  ],
])('it refuses data that you name with %s', (reason, detail, dataSnapshotID) => {
  const ctx = setupTest();

  const picked = ctx.pick(
    [ctx.buildSnapshot('k5', 5, 50, true)],
    [
      ctx.buildSnapshot('d2', 2, 20),
      ctx.buildSnapshot('d3', 3, 40),
      ctx.buildSnapshot('d6', 6, 60, true),
    ],
    dataSnapshotID,
  );

  expect(picked).toStrictEqual([reason, detail]);
});
