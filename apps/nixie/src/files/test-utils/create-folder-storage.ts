import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FileStorage } from '@heynixie/files';

// Keeps the sealed bytes in a folder beside the store, as a storage outside nixie's store does.
export function createFolderStorage(folder: string): FileStorage {
  return {
    write: async (id, sealed) => {
      const partial = join(folder, `${id}.partial`);

      await mkdir(folder, { recursive: true });
      await writeFile(partial, sealed, { flush: true });
      await rename(partial, join(folder, id));
    },
    read: async (id) => {
      try {
        const sealed = await readFile(join(folder, id));

        return new Uint8Array(sealed);
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          return null;
        }

        throw error;
      }
    },
    remove: async (id) => {
      await rm(join(folder, id), { force: true });
      await rm(join(folder, `${id}.partial`), { force: true });
    },
  };
}
