import { readdirSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { COPY_FILES } from '../write-store-copy.ts';
import { RESTORE_KEYS_SUFFIX, RESTORING_SUFFIX } from './constants.ts';
import { parseCopyName } from './parse-copy-name.ts';
import { readStoreNames } from './read-store-names.ts';
import { removePartialCopies } from './remove-partial-copies.ts';

// Ends any upgrade once a start is good, so a forget from then on reaches every copy. A good start
// holds the writer lock, so nothing still writes an unfinished copy or restore. An earlier start may
// have named the store by its real path, and left its copies there.
export function removeUpgradeKeys(dataPath: string): void {
  for (const storePath of new Set(readStoreNames(dataPath))) {
    removeCopyKeys(storePath);
    removePartialCopies(storePath);
  }

  const realPath = realpathSync(dataPath);

  for (const suffix of [
    RESTORE_KEYS_SUFFIX,
    `${RESTORE_KEYS_SUFFIX}.partial`,
    RESTORING_SUFFIX,
    `${RESTORING_SUFFIX}.partial`,
    `${RESTORING_SUFFIX}.partial-wal`,
    `${RESTORING_SUFFIX}.partial-shm`,
  ]) {
    rmSync(`${realPath}${suffix}`, { recursive: true, force: true });
  }
}

// The mark goes first: a kill between the two leaves keys the next good start removes, and never a
// marked copy without the keys a failed upgrade still needs.
function removeCopyKeys(storePath: string): void {
  rmSync(`${storePath}.upgrading`, { force: true });

  const parent = dirname(storePath);

  for (const name of readdirSync(parent)) {
    if (parseCopyName(basename(storePath), name) !== null) {
      rmSync(join(parent, name, COPY_FILES.apart), { force: true });
    }
  }
}
