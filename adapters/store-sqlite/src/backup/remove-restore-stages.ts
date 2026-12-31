import { readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { COPY_FILES } from '../write-store-copy.ts';
import { RESTORE_STAGE_PREFIX } from './constants.ts';
import { isInside } from './is-inside.ts';
import { resolveRealPath } from './resolve-real-path.ts';

// What mkdtemp adds to the prefix.
const STAGE_SUFFIX = /^[A-Za-z0-9]{6}$/u;

// A file that earlier releases wrote beside the joined store.
const EARLIER_MARK = '.nixie-restore';

// A killed restore can leave data and keys joined here, and nothing else. Call under the store's
// writer lock. It keeps a folder that holds anything else, such as a backup, or a protected path.
export function removeRestoreStages(
  storePath: string,
  protectedPaths: readonly (string | null)[],
): void {
  const parent = dirname(storePath);
  const prefix = `${basename(storePath)}${RESTORE_STAGE_PREFIX}`;

  const protectedRealPaths = protectedPaths
    .filter((path) => path !== null)
    .map((path) => resolveRealPath(path));

  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    const folder = join(parent, entry.name);

    if (
      entry.isDirectory() &&
      entry.name.startsWith(prefix) &&
      STAGE_SUFFIX.test(entry.name.slice(prefix.length)) &&
      !protectedRealPaths.some((path) => isInside(path, folder)) &&
      readdirSync(folder).every((name) => name === EARLIER_MARK || name.startsWith(COPY_FILES.data))
    ) {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}
