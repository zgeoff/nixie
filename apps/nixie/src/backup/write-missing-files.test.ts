import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFolderFlushed } from '../files/write-folder-flushed.ts';
import { writeMissingFiles } from './write-missing-files.ts';

function setupTest() {
  const path = mkdtempSync(join(tmpdir(), 'nixie-missing-files-'));

  onTestFinished(() => {
    rmSync(path, { recursive: true, force: true });
  });

  return { from: join(path, 'saved'), path, to: join(path, 'files') };
}

test('it flushes the folder it made, then the folder once the restored files have their names, before it returns', async () => {
  const ctx = setupTest();
  const flushed: { readonly folder: string; readonly names: readonly string[] }[] = [];

  mkdirSync(ctx.from);
  writeFileSync(join(ctx.from, 'fle-1'), 'a picture of the beans');

  await writeMissingFiles(ctx.from, ctx.to, async (path) => {
    const names = readdirSync(path).toSorted();

    await writeFolderFlushed(path);

    flushed.push({ folder: path, names });
  });

  expect(flushed).toStrictEqual([
    { folder: ctx.path, names: ['files', 'saved'] },
    { folder: ctx.to, names: ['fle-1'] },
  ]);
});
