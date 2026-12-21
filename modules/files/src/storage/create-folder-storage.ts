import type { FileStorage } from '../types.ts';

// One folder of the disk, by the names of the files in it. The distribution implements it.
export interface Folder {
  // Writes the whole file, and resolves once its bytes are on the disk.
  readonly writeFlushed: (name: string, bytes: Uint8Array) => Promise<void>;
  readonly rename: (from: string, to: string) => Promise<void>;
  readonly read: (name: string) => Promise<Uint8Array | null>;

  // Removing a name that isn't there is fine.
  readonly remove: (name: string) => Promise<void>;
}

// Keeps the sealed bytes in a folder outside nixie's store. Each file is written beside its final
// name, in the same folder, and renamed once it is whole, so the rename never crosses a filesystem
// and a crash leaves the whole file or none under its name.
export function createFolderStorage(folder: Folder): FileStorage {
  return {
    isInStore: false,
    write: async (id, sealed) => {
      const partial = `${id}.partial`;

      await folder.writeFlushed(partial, sealed);
      await folder.rename(partial, id);
    },
    read: (id) => folder.read(id),
    remove: async (id) => {
      await folder.remove(id);
      await folder.remove(`${id}.partial`);
    },
  };
}
