import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeStaleFiles } from './remove-stale-files.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'remove-stale-files-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { folder };
}

test('it removes a file and a dangling link, and keeps what it was not given', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.folder, 'lock'), '1234');
  await writeFile(join(ctx.folder, 'keep'), 'data');
  await symlink(join(ctx.folder, 'gone', 'target'), join(ctx.folder, 'link'));
  await removeStaleFiles([join(ctx.folder, 'lock'), join(ctx.folder, 'link')]);

  const left = await readdir(ctx.folder);

  expect(left).toStrictEqual(['keep']);
});

test('it accepts a path that is not there', async () => {
  const ctx = await setupTest();

  await removeStaleFiles([join(ctx.folder, 'missing')]);

  const left = await readdir(ctx.folder);

  expect(left).toStrictEqual([]);
});
