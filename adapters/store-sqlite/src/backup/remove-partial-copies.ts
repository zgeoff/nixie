import { readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { COPY_FILES } from '../write-store-copy.ts';
import { UPGRADE_STAGE_MARK } from './constants.ts';
import { parseCopyName } from './parse-copy-name.ts';
import { probeOwnedStage } from './probe-owned-stage.ts';
import { probeUpgradeCopy } from './probe-upgrade-copy.ts';

const PARTIAL_SUFFIX = '.partial';

const STAGE_FILES = new Set(
  Object.values(COPY_FILES).flatMap((file) =>
    ['', '-journal', '-wal', '-shm'].map((suffix) => `${file}${suffix}`),
  ),
);

// Removes each upgrade copy that was cut short, whole: until a copy is finished, its data file can
// hold the keys too, and a restore refuses it. Call it under the store's writer lock.
export function removePartialCopies(dataPath: string): void {
  const parent = dirname(dataPath);

  for (const name of readdirSync(parent)) {
    const folder = join(parent, name);

    if (
      name.endsWith(PARTIAL_SUFFIX) &&
      parseCopyName(basename(dataPath), name.slice(0, -PARTIAL_SUFFIX.length)) !== null &&
      probeOwnedStage(folder, UPGRADE_STAGE_MARK, STAGE_FILES) &&
      !probeUpgradeCopy(folder)
    ) {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}
