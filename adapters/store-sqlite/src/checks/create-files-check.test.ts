import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFilesCheck } from './create-files-check.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'files-check-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    folder,
    readReport: (filesDir: string | null, kept: readonly string[]) =>
      createFilesCheck({
        filesDir,
        listKept: () =>
          Promise.resolve(
            kept.map((name) => ({
              name,
              sealedBytes: 9,
              mediaType: 'image/png',
              uploadedAtMs: Date.UTC(2026, 2, 4),
            })),
          ),
      }).check(new AbortController().signal, () =>
        Promise.reject(new Error('this check reads no store')),
      ),
  };
}

test('it reports ready while the folder holds each kept file', async () => {
  const ctx = setupTest();

  writeFileSync(join(ctx.folder, 'beans'), 'a picture');

  const report = await ctx.readReport(ctx.folder, ['beans']);

  expect(report).toStrictEqual({ isReady: true });
});

test('it reports ready with no folder while nixie keeps no file', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport(join(ctx.folder, 'not-yet'), []);

  expect(report).toStrictEqual({ isReady: true });
});

test.each([
  { state: 'lacks one', name: '.', missing: 1, listed: 'rain, image/png, uploaded 2026-03-04' },
  {
    state: 'is gone',
    name: 'gone',
    missing: 2,
    listed: 'beans, image/png, uploaded 2026-03-04; rain, image/png, uploaded 2026-03-04',
  },
  {
    state: 'is a file',
    name: 'beans',
    missing: 2,
    listed: 'beans, image/png, uploaded 2026-03-04; rain, image/png, uploaded 2026-03-04',
  },
])('it says which files are missing, and what to do, when the folder $state', async (row) => {
  const ctx = setupTest();

  writeFileSync(join(ctx.folder, 'beans'), 'a picture');

  const report = await ctx.readReport(join(ctx.folder, row.name), ['beans', 'rain']);

  expect(report).toStrictEqual({
    isReady: false,
    issues: [
      {
        key: 'missing',
        text: `nixie can't find complete copies of ${String(row.missing)} of the 2 files it keeps in the folder that NIXIE_FILES_DIR names; put that folder back, or fix the setting and start nixie again, or copy the files back from the files folder of a backup. Missing: ${row.listed}.`,
        needsUser: false,
      },
    ],
  });
});

test('it lists the first five missing files, and counts the others', async () => {
  const ctx = setupTest();
  const kept = ['beans', 'fern', 'gate', 'moss', 'rain', 'seed', 'yew'];

  const report = await ctx.readReport(ctx.folder, kept);

  expect(report).toStrictEqual({
    isReady: false,
    issues: [
      expect.objectContaining({
        text: expect.stringMatching(/Missing: beans, [^;]+; fern, .*; rain, [^;]+; and 2 more\.$/u),
      }),
    ],
  });
});

test('it counts a file as missing when a folder has its name', async () => {
  const ctx = setupTest();

  mkdirSync(join(ctx.folder, 'beans'));

  const report = await ctx.readReport(ctx.folder, ['beans']);

  expect(report).toStrictEqual({
    isReady: false,
    issues: [
      expect.objectContaining({
        text: expect.stringMatching(/^nixie can't find complete copies of 1 of the 1 files /u),
      }),
    ],
  });
});

test('it reports a kept attachment cut to an empty file in the health check', async () => {
  const ctx = setupTest();

  writeFileSync(join(ctx.folder, 'beans'), '');

  const report = await ctx.readReport(ctx.folder, ['beans']);

  expect(report).toMatchObject({ isReady: false });
});

test('it says to set the folder when nixie keeps files in one and none is set', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport(null, ['beans', 'rain']);

  expect(report).toStrictEqual({
    isReady: false,
    issues: [
      {
        key: 'missing',
        text: 'nixie keeps files in a folder (2), and NIXIE_FILES_DIR is unset; set it to that folder, then start nixie again.',
        needsUser: false,
      },
    ],
  });
});
