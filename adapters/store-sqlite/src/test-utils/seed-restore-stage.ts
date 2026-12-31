import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RESTORE_STAGE_PREFIX } from '../backup/constants.ts';
import { COPY_FILES } from '../write-store-copy.ts';

// Leaves beside the store's file the folder that a cut restore leaves, and gives its path.
export function seedRestoreStage(storePath: string): string {
  const stage = `${realpathSync(storePath)}${RESTORE_STAGE_PREFIX}a1B2c3`;

  mkdirSync(stage);
  writeFileSync(join(stage, COPY_FILES.data), 'a joined store');

  return stage;
}
