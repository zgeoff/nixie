import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { startBarnHost } from '../test-utils/start-barn-host.ts';
import { writeBackup } from './write-backup.ts';

async function setupTest() {
  const folder = createTempDir('write-backup').path;
  const dataPath = join(folder, 'nixie.db');

  const barn = await startBarnHost({
    path: dataPath,
    atMs: 1000,
    retry: { kind: 'never' },
    post: () => Promise.resolve('posted'),
  });

  onTestFinished(() => barn.stop());

  return {
    folder,
    write: (filesDir: string | null, rootKeyPath: string) =>
      writeBackup(barn.store, {
        folder: join(folder, 'saved'),
        dataPath,
        filesDir,
        rootKeyPath,
        clock: { now: () => 5000, sleep: () => Promise.resolve() },
        ids: {
          uuid: () => crypto.randomUUID(),
          bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
        },
      }),
  };
}

test('it refuses a backup with files once the root key file is gone from under a running host', async () => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');

  mkdirSync(files);

  const answer = await ctx.write(files, join(ctx.folder, 'moved.key'));

  expect({ answer, isWritten: existsSync(join(ctx.folder, 'saved')) }).toStrictEqual({
    answer: {
      kind: 'refused',
      reason: 'no-root-key',
      detail: expect.stringContaining('moved.key, where no file is'),
    },
    isWritten: false,
  });
});

test('it never looks for the root key when the files live in the store', async () => {
  const ctx = await setupTest();

  // A name longer than any file system takes, which a look would throw at.
  const answer = await ctx.write(null, join(ctx.folder, 'k'.repeat(5000)));

  expect(answer).toStrictEqual({ kind: 'written', copyID: expect.any(String), copyMs: 0 });
});
