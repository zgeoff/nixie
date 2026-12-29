import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeRestoreStages } from '../backup/remove-restore-stages.ts';
import { seedRestoreStage } from './seed-restore-stage.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-seed-stage-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = join(folder, 'nixie.db');

  writeFileSync(store, '');

  return { folder, store };
}

test('it leaves a folder that the restore clean-up owns', () => {
  const ctx = setupTest();

  seedRestoreStage(ctx.store);
  removeRestoreStages(ctx.store, []);

  expect(readdirSync(ctx.folder)).toStrictEqual(['nixie.db']);
});
