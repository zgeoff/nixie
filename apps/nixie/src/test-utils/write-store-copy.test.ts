import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestStack } from './create-test-stack.ts';
import { writeInstalledStore } from './write-installed-store.ts';
import { writeStoreCopy } from './write-store-copy.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-store-copy-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  return { folder };
}

test('it refuses to replace a database that a test already copied', async () => {
  const ctx = await setupTest();

  await writeInstalledStore(ctx.folder);

  await expect(writeStoreCopy(ctx.folder)).rejects.toMatchObject({ code: 'EEXIST' });
});
