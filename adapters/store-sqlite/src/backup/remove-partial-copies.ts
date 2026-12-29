import { lstatSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { COPY_FILES } from '../write-store-copy.ts';
import { UPGRADE_STAGE_MARK } from './constants.ts';
import { formatUpgradeStageIdentity } from './format-upgrade-stage-identity.ts';
import { parseCopyName } from './parse-copy-name.ts';
import { probeUpgradeCopy } from './probe-upgrade-copy.ts';

const PARTIAL_SUFFIX = '.partial';

// Removes each upgrade copy that was cut short, whole: until a copy is finished, its data file can
// hold the keys too, and a restore refuses it. Call it under the store's writer lock.
export function removePartialCopies(dataPath: string): void {
  const parent = dirname(dataPath);

  for (const name of readdirSync(parent)) {
    const folder = join(parent, name);

    if (
      name.endsWith(PARTIAL_SUFFIX) &&
      parseCopyName(basename(dataPath), name.slice(0, -PARTIAL_SUFFIX.length)) !== null &&
      (probeUpgradeStage(folder) || probeUpgradeCopy(folder))
    ) {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}

const STAGE_ENTRIES = new Set([
  UPGRADE_STAGE_MARK,
  ...Object.values(COPY_FILES).flatMap((file) =>
    ['', '-journal', '-wal', '-shm'].map((suffix) => `${file}${suffix}`),
  ),
]);

function probeUpgradeStage(folder: string): boolean {
  try {
    const identity = lstatSync(folder, { bigint: true, throwIfNoEntry: false });
    const mark = join(folder, UPGRADE_STAGE_MARK);

    return (
      identity?.isDirectory() === true &&
      lstatSync(mark, { throwIfNoEntry: false })?.isFile() === true &&
      readFileSync(mark, 'utf8') === formatUpgradeStageIdentity(identity) &&
      readdirSync(folder, { withFileTypes: true }).every(
        (entry) => entry.isFile() && STAGE_ENTRIES.has(entry.name),
      )
    );
  } catch {
    return false;
  }
}
