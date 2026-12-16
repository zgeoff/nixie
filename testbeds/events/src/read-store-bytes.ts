import { existsSync, readFileSync } from 'node:fs';

// Every byte SQLite keeps for a store: the database file, its write-ahead log and its shared memory.
export function readStoreBytes(path: string): Buffer {
  const files = [path, `${path}-wal`, `${path}-shm`].filter((file) => existsSync(file));

  return Buffer.concat(files.map((file) => readFileSync(file)));
}
