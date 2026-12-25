import { resolve } from 'node:path';
import type { BackupRestoreRequest, RefusedRestore, RestoreProgress } from './types.ts';

export interface FailedRestore {
  readonly request: BackupRestoreRequest;
  readonly progress: RestoreProgress;
  readonly error: Error;

  // Whether a store is at the data path after the failure.
  readonly hasStore: boolean;
}

// What to say when a read or a write failed before the restored store was in place.
export function buildFailureRefusal(failed: FailedRestore): RefusedRestore {
  const request = failed.request;
  const error = failed.error;

  const state = failed.hasStore
    ? 'the store there stays as it was'
    : 'there is still no store there';

  const sets = failed.progress.isClearingSets
    ? `, and the backups that waited in ${String(request.backupDir)} for the backup job may be gone`
    : '';

  const code = 'code' in error ? String(error.code) : '';
  const next = pickNextStep(code);

  return {
    kind: 'refused',
    reason: 'restore-failed',
    detail: `the backup in ${resolve(request.from)} couldn't be put in place at ${request.dataPath}: ${error.message}; ${state}${sets}. ${next}, then run the restore again`,
  };
}

function pickNextStep(code: string): string {
  if (['ENOSPC', 'EDQUOT', 'SQLITE_FULL'].includes(code)) {
    return 'Make room on the disk';
  }

  // SQLite gives a disk that is full to the last bytes the same code as one that fails.
  return code.startsWith('SQLITE_IOERR')
    ? 'Make room on the disk if it is full, and otherwise check the disk'
    : 'Put that right';
}
