import type { BackupStaging } from '@heynixie/backup-set';
import type { BackupsOptions, CheckOutcome } from '../types.ts';

// What the worker last saw, for the answers that never wait on the folder.
export interface BackupsMemory {
  isLookGood: boolean;
  lastReceivedAtMs: number | null;
  lastCheck: CheckOutcome | null;
}

export interface RoundDeps extends Pick<
  BackupsOptions,
  'everyMs' | 'copyStore' | 'readLineID' | 'openCopy' | 'listKeptFiles'
> {
  readonly staging: BackupStaging;
  readonly startedAtMs: number;
  readonly checkEveryMs: number;
  readonly checkRetryMs: number;
  readonly memory: BackupsMemory;
}
