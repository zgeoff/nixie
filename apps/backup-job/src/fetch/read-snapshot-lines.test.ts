import { expect, test } from 'bun:test';
import { buildMockSnapshotMark } from '../test-utils/build-mock-snapshot-mark.ts';
import { createTestRepository } from '../test-utils/create-test-repository.ts';
import { readSnapshotLines } from './read-snapshot-lines.ts';

async function setupTest() {
  const repositories = { data: createTestRepository('data'), keys: createTestRepository('keys') };

  await repositories.data.create();
  await repositories.keys.create();

  return repositories;
}

test('it prints one line for each snapshot of the data and key repositories', async () => {
  const ctx = await setupTest();

  const mark = buildMockSnapshotMark({ publish: 7, set: 4, why: 'forget' });

  ctx.keys.add({
    snapshotID: 'keys-new',
    shippedAtMs: Date.UTC(2031, 1, 3, 9, 1),
    mark,
    isUnfinished: false,
    paths: ['/keys.db'],
  });

  ctx.data.add({
    snapshotID: 'data-new',
    shippedAtMs: Date.UTC(2031, 1, 3, 9),
    mark,
    isUnfinished: false,
    paths: [],
  });

  const lines = await readSnapshotLines(ctx);

  expect(lines.map((line): unknown => JSON.parse(line))).toStrictEqual([
    {
      repository: 'data',
      snapshotID: 'data-new',
      time: '2031-02-03T09:00:00.000Z',
      set: 4,
      why: 'forget',
      publish: 7,
    },
    {
      repository: 'key',
      snapshotID: 'keys-new',
      time: '2031-02-03T09:01:00.000Z',
      set: 4,
      why: 'forget',
      publish: 7,
    },
  ]);
});

test('it prints a snapshot of another program with its ID and time alone', async () => {
  const ctx = await setupTest();

  ctx.data.add({ snapshotID: 'foreign', mark: null, isUnfinished: false, paths: ['/photos'] });

  const lines = await readSnapshotLines(ctx);

  expect(lines.map((line): unknown => JSON.parse(line))).toStrictEqual([
    {
      repository: 'data',
      snapshotID: 'foreign',
      time: '1970-01-01T00:00:01.000Z',
      set: null,
      why: null,
      publish: null,
    },
  ]);
});

test('it prints nothing for repositories with no snapshot', async () => {
  const ctx = await setupTest();
  const lines = await readSnapshotLines(ctx);

  expect(lines).toStrictEqual([]);
});
