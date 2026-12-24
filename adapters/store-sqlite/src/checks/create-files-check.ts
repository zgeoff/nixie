import { readdir } from 'node:fs/promises';
import type { HealthCheck } from '@heynixie/kernel';
import { countMissingFiles } from '../files-folder/count-missing-files.ts';

export interface FilesCheckOptions {
  // null when no folder is set.
  readonly filesDir: string | null;

  // The name of each file that nixie keeps in a folder.
  readonly listKept: () => Promise<readonly string[]>;
}

// Tells you when files that nixie keeps are gone from their folder, such as after its mount went away.
export function createFilesCheck(options: FilesCheckOptions): HealthCheck {
  return {
    part: 'files',
    weight: 'dependency',
    check: async () => {
      const filesDir = options.filesDir;

      const counted = await countMissingFiles(options.listKept, () => listFileNames(filesDir));

      if (counted.missing === 0) {
        return { isReady: true };
      }

      return {
        isReady: false,
        reason:
          filesDir === null
            ? `nixie keeps files in a folder (${String(counted.kept)}), and NIXIE_FILES_DIR is unset; set it to that folder, then start nixie again`
            : `nixie can't find ${String(counted.missing)} of the ${String(counted.kept)} files it keeps in the folder that NIXIE_FILES_DIR names; put that folder back, or fix the setting and start nixie again, or copy the files back from the files folder of a backup`,
      };
    },
  };
}

// None for a folder that isn't there or can't be read, so the reason still says what to do.
async function listFileNames(folder: string | null): Promise<readonly string[]> {
  if (folder === null) {
    return [];
  }

  try {
    const entries = await readdir(folder, { withFileTypes: true });

    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch {
    return [];
  }
}
