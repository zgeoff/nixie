import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFolderStorage } from '@heynixie/files';
import { openNodeFolder } from '@heynixie/store-sqlite';
import { createTrackedFiles } from './create-tracked-files.ts';

function setupTest() {
  const parent = mkdtempSync(join(tmpdir(), 'v1-files-'));

  onTestFinished(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  const path = join(parent, 'files');

  return { parent, path, storage: createFolderStorage(openNodeFolder(path)) };
}

test('it removes each file it wrote, and the folder it made', async () => {
  const ctx = setupTest();
  const tracked = createTrackedFiles(ctx.storage, { path: ctx.path, isNew: true });

  await tracked.storage.write('peas', new Uint8Array([1]));
  await tracked.storage.write('beans', new Uint8Array([2]));
  await tracked.removeWritten();

  expect(readdirSync(ctx.parent)).toStrictEqual([]);
});

test('it keeps the folder that was there before', async () => {
  const ctx = setupTest();
  const tracked = createTrackedFiles(ctx.storage, { path: ctx.path, isNew: false });

  mkdirSync(ctx.path);

  await tracked.storage.write('peas', new Uint8Array([1]));
  await tracked.removeWritten();

  expect(readdirSync(ctx.path)).toStrictEqual([]);
});

test('it leaves a file that another process put in the folder', async () => {
  const ctx = setupTest();
  const tracked = createTrackedFiles(ctx.storage, { path: ctx.path, isNew: true });

  await tracked.storage.write('peas', new Uint8Array([1]));

  writeFileSync(join(ctx.path, 'other-job'), 'SYNTH-other');

  await tracked.removeWritten();

  expect(readdirSync(ctx.path)).toStrictEqual(['other-job']);
});

test('it removes what a failed write left', async () => {
  const ctx = setupTest();
  const tracked = createTrackedFiles(ctx.storage, { path: ctx.path, isNew: true });

  // A folder at the final name stops the rename, once the bytes are in the partial file.
  mkdirSync(join(ctx.path, 'peas'), { recursive: true });

  const failed = tracked.storage.write('peas', new Uint8Array([1]));

  await expect(failed).rejects.toThrow();

  rmSync(join(ctx.path, 'peas'), { recursive: true });

  await tracked.removeWritten();

  expect(readdirSync(ctx.parent)).toStrictEqual([]);
});
