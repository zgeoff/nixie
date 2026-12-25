import { expect, onTestFinished, test } from 'bun:test';
import { chmod, lstat, mkdir, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DiskEntry } from './build-disk-entries.ts';
import { prepareDisk } from './prepare-disk.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'prepare-disk-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const files: DiskEntry = {
    path: join(folder, 'files'),
    uid: process.getuid?.() ?? 0,
    gid: process.getgid?.() ?? 0,
    mode: 0o700,
    isRecursive: true,
  };

  return { folder, files };
}

test('it puts a folder in place of a link, and leaves what the link points at as it was', async () => {
  const ctx = await setupTest();

  const system = join(ctx.folder, 'system');

  await mkdir(system);
  await chmod(system, 0o755);
  await symlink(system, ctx.files.path);
  await prepareDisk([ctx.files]);

  const made = await lstat(ctx.files.path);
  const kept = await stat(system);

  expect([made.isDirectory(), made.mode & 0o777, kept.mode & 0o777]).toStrictEqual([
    true,
    0o700,
    0o755,
  ]);
});

test('it puts a folder in place of a file', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.files.path, '');
  await prepareDisk([ctx.files]);

  const made = await lstat(ctx.files.path);

  expect(made.isDirectory()).toBeTrue();
});
