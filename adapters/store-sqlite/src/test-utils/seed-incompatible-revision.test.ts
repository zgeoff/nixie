import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { seedIncompatibleRevision } from './seed-incompatible-revision.ts';
import { startBarnHost } from './start-barn-host.ts';

async function setupTest() {
  const path = join(createTempDir('incompatible-log').path, 'garden.db');

  const host = await startBarnHost({
    path,
    atMs: 1000,
    retry: { kind: 'never' },
    post: () => Promise.resolve('posted'),
  });

  await host.stop();

  return { path };
}

test('it replaces only the checksum of the first event log migration', async () => {
  const ctx = await setupTest();

  using db = new Database(ctx.path);

  seedIncompatibleRevision(db);

  const changed = db.query(
    "SELECT owner, position FROM storage_revisions WHERE checksum = 'different'",
  );

  expect(changed.all()).toStrictEqual([{ owner: 'events', position: 0 }]);
});
