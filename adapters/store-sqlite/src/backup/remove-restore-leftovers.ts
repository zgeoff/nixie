import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { RESTORE_STAGE_MARK, RESTORE_STAGE_PREFIX } from './constants.ts';

export function removeRestoreLeftovers(storePath: string): void {
  const parent = dirname(storePath);
  const prefix = `${basename(storePath)}${RESTORE_STAGE_PREFIX}`;

  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix)) {
      continue;
    }

    const stage = join(parent, entry.name);
    const marker = lstatSync(join(stage, RESTORE_STAGE_MARK), { throwIfNoEntry: false });

    if (marker?.isFile() === true) {
      rmSync(stage, { recursive: true, force: true });
    }
  }
}
