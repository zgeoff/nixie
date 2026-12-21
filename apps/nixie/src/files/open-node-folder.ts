import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Folder } from '@heynixie/files';

// The folder on this machine's disk that the files' sealed bytes go in. A write reaches the disk
// before it returns, so a rename after it never names a file the disk lost.
export function openNodeFolder(path: string): Folder {
  return {
    writeFlushed: async (name, bytes) => {
      await mkdir(path, { recursive: true });

      const handle = await open(join(path, name), 'w');

      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
    },
    rename: (from, to) => rename(join(path, from), join(path, to)),
    read: async (name) => {
      try {
        const bytes = await readFile(join(path, name));

        return new Uint8Array(bytes);
      } catch (error) {
        if (isMissing(error)) {
          return null;
        }

        throw error;
      }
    },
    remove: (name) => rm(join(path, name), { force: true }),
  };
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
