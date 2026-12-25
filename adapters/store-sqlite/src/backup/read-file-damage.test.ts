import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileDamage } from './read-file-damage.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-damage-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { path: join(folder, 'keys.db') };
}

test('it gives the reason for a file that is gone', async () => {
  const ctx = setupTest();

  const damage = await readFileDamage(ctx.path);

  expect(damage).toInclude('unable to open database file');
});

test('it says that a file is empty', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.path, '');

  const damage = await readFileDamage(ctx.path);

  expect(damage).toBe('the file is empty');
});
