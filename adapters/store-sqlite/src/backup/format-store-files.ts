// The files that make up one store. A log left behind goes with the restore, and the writes in it are
// then lost to the store that was moved.
export function formatStoreFiles(storePath: string): string {
  return ` with every file whose path starts with ${storePath}, such as ${storePath}-wal`;
}
