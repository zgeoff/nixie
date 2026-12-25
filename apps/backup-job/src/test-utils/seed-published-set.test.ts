import { expect, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import { buildMockSnapshotMark } from './build-mock-snapshot-mark.ts';
import { createTestRepository } from './create-test-repository.ts';
import { seedPublishedSet } from './seed-published-set.ts';

test('it leaves finished data and its keys under the publish number and position it is given', async () => {
  const folder = createTempDir('nixie-backup-job').path;
  const repositories = { data: createTestRepository('data'), keys: createTestRepository('keys') };

  await repositories.data.create();
  await repositories.keys.create();

  await seedPublishedSet(repositories, { publish: 3, logSeq: 100, folder });

  const [data, keys] = await Promise.all([
    repositories.data.listSnapshots(),
    repositories.keys.listSnapshots(),
  ]);

  const mark = buildMockSnapshotMark({ publish: 3, copyID: 'copy-3', set: 3 });

  expect({ data, keys }).toStrictEqual({
    data: [
      {
        snapshotID: 'data-1-finished',
        shippedAtMs: 1000,
        mark,
        isUnfinished: false,
        paths: [expect.stringContaining('nixie.db')],
      },
    ],
    keys: [
      {
        snapshotID: 'keys-1',
        shippedAtMs: 1000,
        mark,
        isUnfinished: false,
        paths: ['/keys.db'],
      },
    ],
  });
});
