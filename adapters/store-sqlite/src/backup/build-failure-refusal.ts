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

  const next = isFullError(error) ? 'Make room on the disk' : 'Put that right';

  return {
    kind: 'refused',
    reason: 'restore-failed',
    detail: `the backup in ${resolve(request.from)} couldn't be put in place at ${request.dataPath}: ${error.message}; ${state}${sets}. ${next}, then run the restore again`,
  };
}

function isFullError(error: Error): boolean {
  return 'code' in error && ['ENOSPC', 'EDQUOT', 'SQLITE_FULL'].includes(String(error.code));
}
