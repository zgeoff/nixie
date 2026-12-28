import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkDataFile } from './check-data-file.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-data-file-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { dataPath: join(folder, 'nixie.db') };
}

test('it refuses a data path with no store and leaves the path empty', () => {
  const ctx = setupTest();
  const issue = checkDataFile(ctx.dataPath);

  expect({ issue, created: existsSync(ctx.dataPath) }).toStrictEqual({
    issue: {
      reason: 'not-installed',
      detail: `no store at ${ctx.dataPath}; run the install first`,
    },
    created: false,
  });
});

test('it refuses an empty file and tells you to keep it and check the data path', () => {
  const ctx = setupTest();

  writeFileSync(ctx.dataPath, '');

  expect(checkDataFile(ctx.dataPath)).toStrictEqual({
    reason: 'partial',
    detail: `the file at ${ctx.dataPath} is empty. Keep the file and check the data path before installing at a new path`,
  });
});

test('it passes a data path that holds a file with content', () => {
  const ctx = setupTest();

  writeFileSync(ctx.dataPath, 'SQLite format 3');

  expect(checkDataFile(ctx.dataPath)).toBeNull();
});

test('it refuses a data path that leads through a file', () => {
  const ctx = setupTest();

  writeFileSync(ctx.dataPath, 'SQLite format 3');

  const dataPath = join(ctx.dataPath, 'nixie.db');

  expect(checkDataFile(dataPath)).toStrictEqual({
    reason: 'unreadable',
    detail: expect.stringContaining(dataPath),
  });
});
