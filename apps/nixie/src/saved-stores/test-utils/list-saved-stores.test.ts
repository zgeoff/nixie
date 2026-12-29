import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SAVED_FILES } from './constants.ts';
import { listSavedStores } from './list-saved-stores.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-list-stores-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { folder };
}

test("it lists each part's store in each whole save, and leaves out a save that was cut", async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.folder, '0002', 'reminders'), { recursive: true });
  await mkdir(join(ctx.folder, '0001', 'reminders'), { recursive: true });
  await mkdir(join(ctx.folder, '0001', 'models'));
  await mkdir(join(ctx.folder, '0003.partial', 'models'), { recursive: true });
  await writeFile(join(ctx.folder, '0002', SAVED_FILES.pendingShapes), 'shape\n');

  const stores = listSavedStores(ctx.folder);

  expect(stores).toStrictEqual(['0001/models', '0001/reminders', '0002/reminders']);
});
