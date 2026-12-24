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

test('it leaves out what no fetch would take: a set cut short, and a snapshot of another program', async () => {
  const ctx = setupTest();

  await ctx.keys.create();

  ctx.data.add({
    snapshotID: 'cut-short',
    mark: buildMockSnapshotMark(),
    isUnfinished: true,
    paths: [],
  });

  ctx.data.add({ snapshotID: 'foreign', mark: null, isUnfinished: false, paths: ['/photos'] });

  const lines = await readSnapshotLines(ctx);

  expect(lines).toStrictEqual([]);
});
