import { open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Folder } from '@heynixie/files';
import { createFolderFlushed } from './create-folder-flushed.ts';
import { writeFolderFlushed } from './write-folder-flushed.ts';

// The folder on this machine's disk that the files' sealed bytes go in. A write returns once the
// file's bytes are on the disk, and a rename once its new name is, so a power cut takes no file that
// the log says is saved. A test passes a stand-in for flushFolder to see when it is called.
export function openNodeFolder(
  path: string,
  flushFolder: typeof writeFolderFlushed = writeFolderFlushed,
): Folder {
  return {
    writeFlushed: async (name, bytes) => {
      await createFolderFlushed(path, flushFolder);

      const handle = await open(join(path, name), 'w');

      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
    },
    rename: async (from, to) => {
      await rename(join(path, from), join(path, to));
      await flushFolder(path);
    },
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
