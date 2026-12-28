import { expect, onTestFinished, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { writeBackup } from '../backup/write-backup.ts';
import { readTableRows } from './read-table-rows.ts';
import { seedLostCopyKey } from './seed-lost-copy-key.ts';
import { startBarnHost } from './start-barn-host.ts';

async function setupTest() {
  const folder = createTempDir('seed-lost-copy-key').path;
  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');
  const saved = join(folder, 'saved');

  writeFileSync(rootKeyPath, 'a key');

  const barn = await startBarnHost({
    path: dataPath,
    atMs: 1000,
    retry: { kind: 'never' },
    post: () => Promise.resolve('posted'),
  });

  onTestFinished(() => barn.stop());

  return {
    barn,
    saved,
    backUp: () =>
      writeBackup(barn.store, {
        folder: saved,
        dataPath,
        filesDir: null,
        rootKeyPath,
        clock: { now: () => 5000, sleep: () => Promise.resolve() },
        ids: {
          uuid: () => crypto.randomUUID(),
          bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
        },
      }),
    readKeyIDs: () =>
      readTableRows(join(saved, 'keys.db'), 'events_keys').map((row) => row['key_id']),
    readNotedKeyIDs: () =>
      readTableRows(join(saved, 'nixie.db'), 'events_log')
        .filter((row) => row['kind'] === 'barn.noted')
        .map((row) => row['key_id']),
  };
}

test('it takes the key of the first event of the kind out of the keys, and no other', async () => {
  const ctx = await setupTest();

  await ctx.barn.capability.act('barn.note', { note: 'the gate code' });
  await ctx.barn.capability.act('barn.note', { note: 'buy seed' });

  const written = await ctx.backUp();

  invariant(written.kind === 'written');

  const before = ctx.readKeyIDs();
  const [first] = ctx.readNotedKeyIDs();

  seedLostCopyKey(ctx.saved, 'barn.noted');

  expect(ctx.readKeyIDs()).toStrictEqual(before.filter((keyID) => keyID !== first));
  expect(before).toContain(first);
});
