import { realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// The store's path as named and with every symlink resolved, each through its real folder.
export function readStoreNames(dataPath: string): readonly string[] {
  return [join(realpathSync(dirname(dataPath)), basename(dataPath)), realpathSync(dataPath)];
}
