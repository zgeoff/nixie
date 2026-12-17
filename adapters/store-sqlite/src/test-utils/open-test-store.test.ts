import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestStore } from './open-test-store.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'open-test-store-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { path: join(folder, 'store.db') };
}

test('it returns an open store for a path in a fresh folder', () => {
  const ctx = setupTest();
  const store = openTestStore(ctx.path);

  onTestFinished(() => {
    store.close();
  });

  expect(store.transaction((sql) => sql.get('SELECT 1 AS one'))).toStrictEqual({ one: 1 });
});

test('it throws when the store is locked', () => {
  const ctx = setupTest();
  const store = openTestStore(ctx.path);

  onTestFinished(() => {
    store.close();
  });

  expect(() => openTestStore(ctx.path)).toThrow('the store did not open: locked');
});
