import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTableRows } from '@heynixie/store-sqlite/test-utils';
import { createTestStack } from '../create-test-stack.ts';
import { writeInstalledStore } from '../write-installed-store.ts';
import { writeOldStore } from './write-old-store.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-old-store-test-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  return {
    folder,

    // Each migration the store has run, with the checksum of its SQL.
    readRevisions: (dataPath: string) =>
      readTableRows(dataPath, 'storage_revisions')
        .map((row) => `${String(row['owner'])} ${String(row['name'])} ${String(row['checksum'])}`)
        .toSorted(),
  };
}

test("it installs today's schema without the tables of agents", async () => {
  const ctx = await setupTest();
  const old = await writeOldStore(ctx.folder);
  const newFolder = await mkdtemp(join(ctx.folder, 'new-'));
  const today = await writeInstalledStore(newFolder);

  expect(ctx.readRevisions(old.dataPath)).toStrictEqual(
    ctx.readRevisions(today.dataPath).filter((revision) => !revision.startsWith('agents ')),
  );
});
