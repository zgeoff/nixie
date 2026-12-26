import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeExportFileWriter } from './make-export-file-writer.ts';
import type { ExportFileResult } from './write-export-file.ts';

function setupTest(result: ExportFileResult) {
  const made = mkdtempSync(join(tmpdir(), 'nixie-export-path-'));
  const folder = realpathSync(made);

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const dataPath = join(folder, 'nixie.db');

  writeFileSync(dataPath, '');

  const writtenPaths: string[] = [];

  // Not there until a test makes it.
  const webDir = join(folder, 'web');
  const filesDir = join(folder, 'files');

  const writeFile = makeExportFileWriter({ dataPath, webDir, filesDir }, (request) => {
    writtenPaths.push(request.path);

    return Promise.resolve(result);
  });

  return {
    folder,
    webDir,
    filesDir,
    writtenPaths,
    write: (path: string) =>
      writeFile({
        path,
        table: 'events',
        columns: [],
        rows: new ReadableStream(),
        signal: new AbortController().signal,
      }),
  };
}

test('it writes to a new path in a folder that exists', async () => {
  const ctx = setupTest({ kind: 'written', remove: () => {} });
  const path = join(ctx.folder, 'log.db');

  const answer = await ctx.write(path);

  expect({ answer, writtenPaths: ctx.writtenPaths }).toStrictEqual({
    answer: { kind: 'written', remove: expect.any(Function) },
    writtenPaths: [path],
  });
});

test("it refuses a relative path, so nixie's working folder never decides where the log goes", async () => {
  const ctx = setupTest({ kind: 'written', remove: () => {} });

  const answer = await ctx.write('log.db');

  expect({ answer, writtenPaths: ctx.writtenPaths }).toStrictEqual({
    answer: {
      kind: 'refused',
      refusal: {
        reason: 'not-absolute',
        detail: 'log.db is not an absolute path; name the file by its absolute path',
      },
    },
    writtenPaths: [],
  });
});

test('it refuses a file in a folder that does not exist', async () => {
  const ctx = setupTest({ kind: 'written', remove: () => {} });

  const answer = await ctx.write(join(ctx.folder, 'absent', 'log.db'));

  expect({ answer, writtenPaths: ctx.writtenPaths }).toStrictEqual({
    answer: {
      kind: 'refused',
      refusal: {
        reason: 'no-parent',
        detail: `${join(ctx.folder, 'absent')} does not exist; make it first, or name a file in a folder that does`,
      },
    },
    writtenPaths: [],
  });
});

test.each([
  'nixie.db-journal',
  'nixie.db-wal',
  'nixie.db-shm',
  'nixie.db-lock',
  'nixie.db-lock-journal',
  'nixie.db.upgrading',
])('it refuses %s, a name nixie keeps beside the store', async (name) => {
  const ctx = setupTest({ kind: 'written', remove: () => {} });
  const path = join(ctx.folder, name);

  const answer = await ctx.write(path);

  expect({ answer, writtenPaths: ctx.writtenPaths }).toStrictEqual({
    answer: {
      kind: 'refused',
      refusal: {
        reason: 'path-reserved',
        detail: `${path} is a name nixie keeps for itself; name another file`,
      },
    },
    writtenPaths: [],
  });
});

test('it refuses a kept name reached through a link to the folder', async () => {
  const ctx = setupTest({ kind: 'written', remove: () => {} });
  const linked = join(ctx.folder, 'linked');

  symlinkSync(ctx.folder, linked);

  const answer = await ctx.write(join(linked, 'nixie.db-wal'));

  expect(answer).toMatchObject({ kind: 'refused', refusal: { reason: 'path-reserved' } });
});

test.each([
  ['the web folder', 'web'],
  ['a folder inside the web folder', 'web/assets'],
  ['the web folder reached through a link', 'linked'],
])('it refuses a file in %s, which nixie serves with no sign-in', async (_case, name) => {
  const ctx = setupTest({ kind: 'written', remove: () => {} });

  mkdirSync(join(ctx.webDir, 'assets'), { recursive: true });
  symlinkSync(ctx.webDir, join(ctx.folder, 'linked'));

  const path = join(ctx.folder, name, 'log.db');

  const answer = await ctx.write(path);

  expect({ answer, writtenPaths: ctx.writtenPaths }).toStrictEqual({
    answer: {
      kind: 'refused',
      refusal: {
        reason: 'path-reserved',
        detail: `${path} is in ${ctx.webDir}, which nixie can serve with no sign-in. Name a file outside it`,
      },
    },
    writtenPaths: [],
  });
});

test.each([
  ['the files folder', 'files'],
  ['a folder inside the files folder', 'files/older'],
  ['the files folder reached through a link', 'linked'],
])('it refuses a file in %s, which a backup job sends to storage', async (_case, name) => {
  const ctx = setupTest({ kind: 'written', remove: () => {} });

  mkdirSync(join(ctx.filesDir, 'older'), { recursive: true });
  symlinkSync(ctx.filesDir, join(ctx.folder, 'linked'));

  const path = join(ctx.folder, name, 'log.db');

  const answer = await ctx.write(path);

  expect({ answer, writtenPaths: ctx.writtenPaths }).toStrictEqual({
    answer: {
      kind: 'refused',
      refusal: {
        reason: 'path-reserved',
        detail: `${path} is in ${ctx.filesDir}, the files folder, which a backup job sends to storage whole, so your log would go there in clear text. Name a file outside it`,
      },
    },
    writtenPaths: [],
  });
});

test("it writes into a folder whose name only starts with the web folder's", async () => {
  const ctx = setupTest({ kind: 'written', remove: () => {} });

  mkdirSync(ctx.webDir);
  mkdirSync(join(ctx.folder, 'web-exports'));

  const path = join(ctx.folder, 'web-exports', 'log.db');

  const answer = await ctx.write(path);

  expect({ answer, writtenPaths: ctx.writtenPaths }).toStrictEqual({
    answer: { kind: 'written', remove: expect.any(Function) },
    writtenPaths: [path],
  });
});

test('it writes to the folder that the checks looked in when a link leads there', async () => {
  const ctx = setupTest({ kind: 'written', remove: () => {} });

  mkdirSync(join(ctx.folder, 'exports'));
  symlinkSync(join(ctx.folder, 'exports'), join(ctx.folder, 'linked'));

  await ctx.write(join(ctx.folder, 'linked', 'log.db'));

  expect(ctx.writtenPaths).toStrictEqual([join(ctx.folder, 'exports', 'log.db')]);
});

test('it says which path exists, and what a leftover partial file is', async () => {
  const ctx = setupTest({ kind: 'path-exists', path: '/exports/log.db.partial' });

  const answer = await ctx.write(join(ctx.folder, 'log.db'));

  expect(answer).toStrictEqual({
    kind: 'refused',
    refusal: {
      reason: 'path-exists',
      detail:
        '/exports/log.db.partial exists, which an export that was cut off can leave; delete it when no export is running, or name a new file',
    },
  });
});

test('it says why the file cannot be written', async () => {
  const ctx = setupTest({ kind: 'unwritable', detail: 'EACCES: permission denied' });
  const path = join(ctx.folder, 'log.db');

  const answer = await ctx.write(path);

  expect(answer).toStrictEqual({
    kind: 'refused',
    refusal: {
      reason: 'unwritable',
      detail: `nixie can't write ${path}: EACCES: permission denied; name a file in a folder that nixie can write, on a disk with room`,
    },
  });
});
