import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readStoreBytes } from './read-store-bytes.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'store-bytes-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { path: join(folder, 'store.db') };
}

test('it reads the database, WAL and shared-memory files that exist, in that order', () => {
  const ctx = setupTest();

  writeFileSync(ctx.path, 'main');
  writeFileSync(`${ctx.path}-wal`, 'wal');

  expect(readStoreBytes(ctx.path).toString()).toBe('mainwal');
});
