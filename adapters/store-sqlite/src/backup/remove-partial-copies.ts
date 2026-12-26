import { readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseCopyName } from './parse-copy-name.ts';

const PARTIAL_SUFFIX = '.partial';

// Removes each upgrade copy that was cut short, whole: until a copy is finished, its data file can
// hold the keys too, and a restore refuses it. Call it under the store's writer lock.
export function removePartialCopies(dataPath: string): void {
  const parent = dirname(dataPath);

  for (const name of readdirSync(parent)) {
    if (
      name.endsWith(PARTIAL_SUFFIX) &&
      parseCopyName(basename(dataPath), name.slice(0, -PARTIAL_SUFFIX.length)) !== null
    ) {
      rmSync(join(parent, name), { recursive: true, force: true });
    }
  }
}
