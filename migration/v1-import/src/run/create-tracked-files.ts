import { existsSync, rmdirSync } from 'node:fs';
import type { FileStorage } from '@heynixie/files';

export interface TrackedFiles {
  // The storage it was given, which now remembers each file it writes.
  readonly storage: FileStorage;

  // Drop the folder created for the lock when the import needed no files.
  readonly removeUnusedFolder: () => void;

  // Removes each file written through it, and the folder when the import made it. A failure must not
  // hide the refusal being returned, so it goes to stderr.
  readonly removeWritten: () => Promise<void>;
}

export interface FilesFolder {
  readonly path: string;

  // whether the import makes it
  readonly isNew: boolean;
}

// Remembers what one import writes, so a refusal takes away those files and nothing else that
// another process put in the folder.
export function createTrackedFiles(storage: FileStorage, folder: FilesFolder): TrackedFiles {
  const writtenIDs = new Set<string>();

  return {
    storage: {
      ...storage,
      write: async (id, sealed) => {
        // Before the write, because one that fails halfway leaves a part of the file.
        writtenIDs.add(id);

        await storage.write(id, sealed);
      },
    },
    removeUnusedFolder: () => {
      if (folder.isNew && writtenIDs.size === 0) {
        removeFolderQuietly(folder.path);
      }
    },
    removeWritten: async () => {
      for (const id of writtenIDs) {
        try {
          await storage.remove(id);
        } catch {
          process.stderr.write(
            `could not remove the file ${id} from ${folder.path}; delete it by hand\n`,
          );
        }
      }

      if (folder.isNew && existsSync(folder.path)) {
        removeFolderQuietly(folder.path);
      }
    },
  };
}

// Removes an empty folder only, so what another process put there stays.
function removeFolderQuietly(path: string): void {
  try {
    rmdirSync(path);
  } catch {
    process.stderr.write(`could not remove the folder ${path}; look at what it holds\n`);
  }
}
