import { lstatSync } from 'node:fs';

// The files to move with a store that goes aside. A log left behind goes with the restore, and the
// writes in it are then lost to the store that was moved. A link left behind points at nothing, and a
// restore refuses that.
export function readStoreFiles(dataPath: string, storePath: string): string {
  const files = `every file whose path starts with ${storePath}, such as ${storePath}-wal`;
  const info = lstatSync(dataPath, { throwIfNoEntry: false });

  return info?.isSymbolicLink() === true ? `the link at ${dataPath} and ${files}` : files;
}
