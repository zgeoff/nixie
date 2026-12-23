import { existsSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { COPY_FILES } from '../write-store-copy.ts';
import { RESTORE_KEYS_SUFFIX, RESTORING_SUFFIX } from './constants.ts';

// Ends any upgrade once a start is good, so a forget from then on reaches every copy. The mark goes
// first: a kill between the two leaves keys the next good start removes, and never a marked copy
// without the keys a failed upgrade still needs.
export function removeUpgradeKeys(dataPath: string): void {
  rmSync(`${dataPath}.upgrading`, { force: true });

  // A good start holds the writer lock, so nothing still writes an unfinished copy or restore.
  const parent = dirname(dataPath);
  const prefix = `${basename(dataPath)}.schema-`;

  for (const name of readdirSync(parent)) {
    if (!name.startsWith(prefix)) {
      continue;
    }

    // Until a copy is whole, its data file can hold the keys too, and a restore refuses it.
    if (name.endsWith('.partial')) {
      rmSync(join(parent, name), { recursive: true, force: true });
    } else {
      rmSync(join(parent, name, COPY_FILES.apart), { force: true });
    }
  }

  const realPath = existsSync(dataPath) ? realpathSync(dataPath) : dataPath;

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
