import { join } from 'node:path';
import type { RestoreCheckOutcome } from '@heynixie/wire';
import { formatBackupFile, restoreCheckLayout } from '@heynixie/wire';
import type { FetchFiles } from '../fetch/run-backup-fetch';
import { runBackupFetch } from '../fetch/run-backup-fetch';
import type { JobFiles } from '../local-job-files';
import type { BackupRepos } from '../publish/publish-backup-set';

export interface RestoreCheckFetchRequest {
  readonly stagingDir: string;
  readonly repos: BackupRepos;
  readonly files: JobFiles;
  readonly fetchFiles: FetchFiles;
  readonly now: () => number;
}

// null: nixie asked for no check, or the job answered the request already
export async function runRestoreCheckFetch(
  request: RestoreCheckFetchRequest,
): Promise<RestoreCheckOutcome | null> {
  const directory = join(request.stagingDir, restoreCheckLayout.directory);
  const copies = join(directory, restoreCheckLayout.copies);

  const isRequested = await request.files.probeFile(join(directory, restoreCheckLayout.request));
  const isAnswered = await request.files.probeFile(join(directory, restoreCheckLayout.outcome));

  if (!isRequested || isAnswered) {
    return null;
  }

  // a crash can leave half a fetch, and the fetch refuses a directory that holds anything
  await request.fetchFiles.removeDirectory(copies);

  const fetched = await runBackupFetch({
    repos: request.repos,
    files: request.fetchFiles,
    directory: copies,
    dataSnapshotID: null,
    now: request.now,
  });

  const outcome: RestoreCheckOutcome =
    fetched.status === 'fetched'
      ? { format: 1, writtenAt: request.now(), status: 'fetched', step: null }
      : { format: 1, writtenAt: request.now(), status: 'failed', step: fetched.step };

  await writeOutcome(request.files, directory, outcome);

  return outcome;
}

// The rename leaves nixie a whole outcome or none.
async function writeOutcome(
  files: JobFiles,
  directory: string,
  outcome: RestoreCheckOutcome,
): Promise<void> {
  const path = join(directory, restoreCheckLayout.outcome);
  const partial = `${path}.partial`;

  await files.writeFile(partial, formatBackupFile(outcome));
  await files.writeToDisk(partial);
  await files.renameFile(partial, path);
  await files.writeToDisk(directory);
}
