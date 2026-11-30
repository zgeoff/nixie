import { join } from 'node:path';
import type { RestoreCheckOutcome } from '@heynixie/wire/backup';
import {
  formatBackupFile,
  parseBackupFile,
  restoreCheckLayout,
  restoreCheckOutcomeSchema,
  restoreCheckRequestSchema,
} from '@heynixie/wire/backup';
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

// null: nixie asked for no check, the job answered the request already, or nixie withdrew the
// request while the job fetched
export async function runRestoreCheckFetch(
  request: RestoreCheckFetchRequest,
): Promise<RestoreCheckOutcome | null> {
  const directory = join(request.stagingDir, restoreCheckLayout.directory);
  const fetchDirectory = join(request.stagingDir, restoreCheckLayout.fetchDirectory);
  const copies = join(fetchDirectory, restoreCheckLayout.copies);

  const requestedAt = await readRequestedAt(request.files, directory);

  if (requestedAt === null) {
    return null;
  }

  const answeredAt = await readAnsweredAt(request.files, fetchDirectory, requestedAt);

  if (answeredAt === requestedAt) {
    return null;
  }

  // a crash can leave half a fetch, and the fetch refuses a directory that holds anything
  await request.fetchFiles.removeDirectory(fetchDirectory);

  const fetched = await runBackupFetch({
    repos: request.repos,
    files: request.fetchFiles,
    directory: copies,
    dataSnapshotID: null,
    now: request.now,
  });

  // nixie removes the request of a check that went unanswered for a day, so the job answers only a
  // request that still stands
  const stillRequestedAt = await readRequestedAt(request.files, directory);

  if (stillRequestedAt !== requestedAt) {
    await request.fetchFiles.removeDirectory(fetchDirectory);

    return null;
  }

  const outcome: RestoreCheckOutcome =
    fetched.status === 'fetched'
      ? { format: 1, requestedAt, writtenAt: request.now(), status: 'fetched', step: null }
      : { format: 1, requestedAt, writtenAt: request.now(), status: 'failed', step: fetched.step };

  await request.fetchFiles.createDirectory(fetchDirectory);

  await writeOutcome(request.files, fetchDirectory, outcome);

  return outcome;
}

// null: no request, or one that nixie removed while the job read it
async function readRequestedAt(files: JobFiles, directory: string): Promise<number | null> {
  const path = join(directory, restoreCheckLayout.request);

  if (!(await files.probeFile(path))) {
    return null;
  }

  try {
    const text = await files.readText(path);

    const parsed = parseBackupFile(text, restoreCheckRequestSchema);

    return 'refused' in parsed ? null : parsed.value.requestedAt;
  } catch (error) {
    const isPresent = await files.probeFile(path);

    if (isPresent) {
      throw error;
    }

    return null;
  }
}

// null: no outcome, or one that does not parse
async function readAnsweredAt(
  files: JobFiles,
  fetchDirectory: string,
  requestedAt: number,
): Promise<number | null> {
  const path = join(fetchDirectory, restoreCheckLayout.outcome(requestedAt));

  if (!(await files.probeFile(path))) {
    return null;
  }

  const text = await files.readText(path);

  const parsed = parseBackupFile(text, restoreCheckOutcomeSchema);

  return 'refused' in parsed ? null : parsed.value.requestedAt;
}

// The rename leaves nixie a whole outcome or none. The file name carries the request's time, so
// nixie reads only the outcome of the request that stands.
async function writeOutcome(
  files: JobFiles,
  directory: string,
  outcome: RestoreCheckOutcome,
): Promise<void> {
  const path = join(directory, restoreCheckLayout.outcome(outcome.requestedAt));
  const partial = `${path}.partial`;

  await files.writeFile(partial, formatBackupFile(outcome));
  await files.writeToDisk(partial);
  await files.renameFile(partial, path);

  // nixie removes the folder as soon as it has read the outcome, which can come before this sync
  try {
    await files.writeToDisk(directory);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error;
    }
  }
}
