import { existsSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import type { ReadVolume } from '@heynixie/store-sqlite';

// Reads each volume as 93% full for as long as a file lies at the path, and as it is otherwise. It
// fills no disk.
export function makeSwitchedVolumeReader(fullPath: string | undefined): ReadVolume {
  return (path) =>
    fullPath !== undefined && existsSync(fullPath)
      ? Promise.resolve({ blocks: 100, bavail: 7 })
      : statfs(path);
}
