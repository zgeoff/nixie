import { mkdir } from 'node:fs/promises';
import { toSettledResult } from '@zgeoff/std';

interface FoldersIssue {
  readonly reason: string;
  readonly detail: string;
}

// Makes the folder that the files' bytes go in when it isn't there, and says why it can't, or null.
// A backup refuses a files folder that isn't there, since a missing mount looks the same.
export async function createFilesFolder(filesDir: string): Promise<FoldersIssue | null> {
  const made = await toSettledResult(mkdir(filesDir, { recursive: true, mode: 0o700 }));

  return made.status === 'fulfilled'
    ? null
    : {
        reason: 'no-files-folder',
        detail: `nixie can't make the folder ${filesDir} that NIXIE_FILES_DIR names; set it to a folder that nixie can write`,
      };
}
