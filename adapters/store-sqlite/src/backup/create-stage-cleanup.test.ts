import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedRestoreStage } from '../test-utils/seed-restore-stage.ts';
import { createStageCleanup } from './create-stage-cleanup.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-stages-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    folder,

    // A store's file, with the folder that a cut restore leaves beside it.
    writeStoreWithStage: (name: string) => {
      const store = join(folder, name);

      writeFileSync(store, '');
      seedRestoreStage(store);
    },
    linkStore: (name: string, target: string) => {
      rmSync(join(folder, name), { force: true });
      symlinkSync(join(folder, target), join(folder, name));
    },
    createCleanup: (name: string, protectedPaths: readonly string[] = []) =>
      createStageCleanup(join(folder, name), protectedPaths, () => {}),
    readStages: () => readdirSync(folder).filter((name) => name.includes('.restoring-')),
  };
}

test('it clears the stage beside the real file when the store is named through a symlink', () => {
  const ctx = setupTest();

  ctx.writeStoreWithStage('nixie.db');
  ctx.linkStore('linked.db', 'nixie.db');
  ctx.createCleanup('linked.db')();

  expect(ctx.readStages()).toStrictEqual([]);
});

test('it clears the stage of a store that sits in the files folder', () => {
  const ctx = setupTest();

  ctx.writeStoreWithStage('nixie.db');
  ctx.createCleanup('nixie.db', [ctx.folder])();

  expect(ctx.readStages()).toStrictEqual([]);
});

test('it clears the stage that an earlier release left with a marker file in it', () => {
  const ctx = setupTest();

  ctx.writeStoreWithStage('nixie.db');

  writeFileSync(join(ctx.folder, 'nixie.db.restoring-a1B2c3', '.nixie-restore'), '1:2');

  ctx.createCleanup('nixie.db')();

  expect(ctx.readStages()).toStrictEqual([]);
});

test('it leaves a store that the configured path links to in a folder that is named as a stage', () => {
  const ctx = setupTest();

  ctx.writeStoreWithStage('nixie.db');
  ctx.linkStore('nixie.db', join('nixie.db.restoring-a1B2c3', 'nixie.db'));
  ctx.createCleanup('nixie.db')();

  expect(ctx.readStages()).toStrictEqual(['nixie.db.restoring-a1B2c3']);
});

test.each([
  { holds: 'a backup', file: 'keys.db' },
  { holds: "the user's own file", file: 'seeds.csv' },
])('it leaves a folder that is named as a stage and holds $holds', (row) => {
  const ctx = setupTest();

  ctx.writeStoreWithStage('nixie.db');

  writeFileSync(join(ctx.folder, 'nixie.db.restoring-a1B2c3', row.file), 'text to keep');

  ctx.createCleanup('nixie.db')();

  expect(ctx.readStages()).toStrictEqual(['nixie.db.restoring-a1B2c3']);
});

test('it leaves the stage of a store that the symlink is moved to after the store was opened', () => {
  const ctx = setupTest();

  ctx.writeStoreWithStage('nixie.db');
  ctx.writeStoreWithStage('other.db');
  ctx.linkStore('linked.db', 'nixie.db');

  const clear = ctx.createCleanup('linked.db');

  ctx.linkStore('linked.db', 'other.db');

  clear();

  expect(ctx.readStages()).toStrictEqual(['other.db.restoring-a1B2c3']);
});
