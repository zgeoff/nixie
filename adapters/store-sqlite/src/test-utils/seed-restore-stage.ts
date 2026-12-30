import { lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { RESTORE_STAGE_MARK, RESTORE_STAGE_PREFIX } from '../backup/constants.ts';
import { formatStageIdentity } from '../backup/format-stage-identity.ts';

// Leaves beside the store's file the marked folder that a cut restore leaves, and gives its path.
export function seedRestoreStage(storePath: string): string {
  const stage = `${realpathSync(storePath)}${RESTORE_STAGE_PREFIX}a1B2c3`;

  mkdirSync(stage);

  const identity = formatStageIdentity(lstatSync(stage, { bigint: true }), stage);

  writeFileSync(`${stage}/${RESTORE_STAGE_MARK}`, identity);

  return stage;
}
