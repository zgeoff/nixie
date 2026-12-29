import { readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { COPY_FILES } from '../write-store-copy.ts';
import { RESTORE_STAGE_MARK, RESTORE_STAGE_PREFIX } from './constants.ts';
import { isInside } from './is-inside.ts';
import { probeOwnedStage } from './probe-owned-stage.ts';
import { resolveRealPath } from './resolve-real-path.ts';

const STAGE_FILES = new Set(
  [COPY_FILES.data, `${COPY_FILES.data}.partial`].flatMap((file) =>
    ['', '-journal', '-wal', '-shm'].map((suffix) => `${file}${suffix}`),
  ),
);

// A killed restore can leave data and keys joined here. Call under the store's writer lock.
export function removeRestoreStages(
  storePath: string,
  protectedPaths: readonly (string | null)[],
): void {
  const parent = dirname(storePath);
  const prefix = `${basename(storePath)}${RESTORE_STAGE_PREFIX}`;

  const protectedRealPaths = protectedPaths
    .filter((path) => path !== null)
    .map((path) => resolveRealPath(path));

  for (const name of readdirSync(parent)) {
    const folder = join(parent, name);

    if (
      name.startsWith(prefix) &&
      !protectedRealPaths.some((path) => isInside(path, folder) || isInside(folder, path)) &&
      probeOwnedStage(folder, RESTORE_STAGE_MARK, STAGE_FILES)
    ) {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}
