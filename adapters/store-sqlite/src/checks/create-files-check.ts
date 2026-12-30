import type { HealthCheck } from '@heynixie/kernel';
import { countMissingInFolder } from '../files-folder/count-missing-in-folder.ts';
import type { KeptFolder } from '../files-folder/count-missing-in-folder.ts';

// Tells you when files that nixie keeps are gone from their folder, such as after its mount went away.
export function createFilesCheck(folder: KeptFolder): HealthCheck {
  return {
    part: 'files',
    weight: 'dependency',
    check: async () => {
      const counted = await countMissingInFolder(folder);

      if (counted.missing === 0) {
        return { isReady: true };
      }

      return {
        isReady: false,
        reason:
          folder.filesDir === null
            ? `nixie keeps files in a folder (${String(counted.kept)}), and NIXIE_FILES_DIR is unset; set it to that folder, then start nixie again`
            : `nixie can't find complete copies of ${String(counted.missing)} of the ${String(counted.kept)} files it keeps in the folder that NIXIE_FILES_DIR names; put that folder back, or fix the setting and start nixie again, or copy the files back from the files folder of a backup`,
      };
    },
  };
}
