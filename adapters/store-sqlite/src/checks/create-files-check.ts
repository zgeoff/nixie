import { formatMissingFile } from '@heynixie/contract/host';
import type { BackupFilesReport } from '@heynixie/contract/host';
import type { HealthCheck } from '@heynixie/kernel';
import { listMissingInFolder } from '../files-folder/list-missing-in-folder.ts';
import type { KeptFolder } from '../files-folder/list-missing-in-folder.ts';

// Tells you when files that nixie keeps are gone from their folder, such as after its mount went away.
export function createFilesCheck(folder: KeptFolder): HealthCheck {
  return {
    part: 'files',
    weight: 'dependency',
    check: async () => {
      const report = await listMissingInFolder(folder);

      if (report.missing.length === 0) {
        return { isReady: true };
      }

      const text =
        folder.filesDir === null
          ? `nixie keeps files in a folder (${String(report.kept)}), and NIXIE_FILES_DIR is unset; set it to that folder, then start nixie again.`
          : `nixie can't find complete copies of ${String(report.missing.length)} of the ${String(report.kept)} files it keeps in the folder that NIXIE_FILES_DIR names; put that folder back, or fix the setting and start nixie again, or copy the files back from the files folder of a backup. Missing: ${formatMissing(report.missing)}.`;

      return { isReady: false, issues: [{ key: 'missing', text, needsUser: false }] };
    },
  };
}

// A folder that went away lacks every file, and its reason must still fit on a page.
const LISTED_FILES = 5;

function formatMissing(missing: BackupFilesReport['missing']): string {
  const listed = missing.slice(0, LISTED_FILES).map((file) => formatMissingFile(file));
  const others = missing.length - listed.length;

  return [...listed, ...(others > 0 ? [`and ${String(others)} more`] : [])].join('; ');
}
