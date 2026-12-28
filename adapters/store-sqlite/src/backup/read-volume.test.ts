import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateEnv } from '@zgeoff/testing';
import { readVolume } from './read-volume.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-volume-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { folder };
}

test('it says that journals share the volume when SQLite is told to write them there', () => {
  const ctx = setupTest();

  updateEnv('SQLITE_TMPDIR', ctx.folder);

  expect(readVolume(ctx.folder)).toStrictEqual({
    freeBytes: expect.any(Number),
    holdsJournals: true,
  });
});

test('it says that journals are elsewhere when SQLite is told to write them to another volume', () => {
  updateEnv('SQLITE_TMPDIR', tmpdir());

  expect(readVolume('/proc').holdsJournals).toBe(false);
});

test('it passes over a folder that is missing, as SQLite does', () => {
  const ctx = setupTest();

  updateEnv('SQLITE_TMPDIR', join(ctx.folder, 'missing'));
  updateEnv('TMPDIR', ctx.folder);

  expect(readVolume(ctx.folder).holdsJournals).toBe(true);
});
