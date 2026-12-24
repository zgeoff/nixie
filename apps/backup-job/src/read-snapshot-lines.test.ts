import { expect, test } from 'bun:test';
import { readSnapshotLines } from './read-snapshot-lines.ts';
import { buildMockSnapshotMark } from './test-utils/build-mock-snapshot-mark.ts';
import { createTestRepository } from './test-utils/create-test-repository.ts';

function setupTest() {
  return { data: createTestRepository('data'), keys: createTestRepository('keys') };
}

test('it prints one line for each backup of the data and the keys, the oldest first', async () => {
  const ctx = setupTest();
  const nineMs = Date.UTC(2031, 1, 3, 9);
  const older = buildMockSnapshotMark({ publish: 6, set: 3, takenAtMs: nineMs });

  const newer = buildMockSnapshotMark({
    publish: 7,
    set: 4,
    why: 'forget',
    takenAtMs: nineMs + 3_600_000,
  });

  ctx.data.add({ snapshotID: 'data-new', mark: newer, isUnfinished: false, paths: [] });
  ctx.data.add({ snapshotID: 'data-old', mark: older, isUnfinished: false, paths: [] });
  ctx.keys.add({ snapshotID: 'keys-new', mark: newer, isUnfinished: false, paths: ['/keys.db'] });

  const lines = await readSnapshotLines(ctx);

  expect(lines.map((line): unknown => JSON.parse(line))).toStrictEqual([
    {
      repository: 'data',
      snapshotID: 'data-old',
      time: '2031-02-03T09:00:00.000Z',
      set: 3,
      why: 'schedule',
    },
    {
      repository: 'data',
      snapshotID: 'data-new',
      time: '2031-02-03T10:00:00.000Z',
      set: 4,
      why: 'forget',
    },
    {
      repository: 'keys',
      snapshotID: 'keys-new',
      time: '2031-02-03T10:00:00.000Z',
      set: 4,
      why: 'forget',
    },
  ]);
});

test('it leaves out the data that nixie left behind at a restore, once newer keys are in storage', async () => {
  const ctx = setupTest();
  const kept = buildMockSnapshotMark({ publish: 1, logSeq: 100 });
  const leftBehind = buildMockSnapshotMark({ publish: 2, logSeq: 200 });

  const next = buildMockSnapshotMark({
    publish: 3,
    logSeq: 250,
    lines: [
      { lineID: 'first', fromSeq: 0 },
      { lineID: 'restored', fromSeq: 101 },
    ],
  });

  ctx.data.add({ snapshotID: 'data-kept', mark: kept, isUnfinished: false, paths: [] });
  ctx.data.add({ snapshotID: 'data-left', mark: leftBehind, isUnfinished: false, paths: [] });
  ctx.data.add({ snapshotID: 'data-next', mark: next, isUnfinished: false, paths: [] });
  ctx.keys.add({ snapshotID: 'keys-next', mark: next, isUnfinished: false, paths: ['/keys.db'] });

  const lines = await readSnapshotLines(ctx);

  expect(lines.map((line): unknown => JSON.parse(line))).toStrictEqual([
    expect.objectContaining({ snapshotID: 'data-kept' }),
    expect.objectContaining({ snapshotID: 'data-next' }),
    expect.objectContaining({ snapshotID: 'keys-next' }),
  ]);
});

test('it leaves out what no fetch would take: a set cut short, and a snapshot of another program', async () => {
  const ctx = setupTest();

  ctx.keys.add({
    snapshotID: 'keys-new',
    mark: buildMockSnapshotMark(),
    isUnfinished: false,
    paths: ['/keys.db'],
  });

  ctx.data.add({
    snapshotID: 'cut-short',
    mark: buildMockSnapshotMark(),
    isUnfinished: true,
    paths: [],
  });

  ctx.data.add({ snapshotID: 'foreign', mark: null, isUnfinished: false, paths: ['/photos'] });

  const lines = await readSnapshotLines(ctx);

  expect(lines.map((line): unknown => JSON.parse(line))).toStrictEqual([
    expect.objectContaining({ snapshotID: 'keys-new' }),
  ]);
});
