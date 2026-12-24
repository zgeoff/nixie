import type { BackupSource, BackupsOptions, CheckOutcome } from '../types.ts';

// What the worker last saw, for the answers that never wait on the folder.
export interface BackupsMemory {
  isLookGood: boolean;
  lastReceivedAtMs: number | null;
  lastCheck: CheckOutcome | null;
}

export interface RoundDeps extends BackupSource, Pick<BackupsOptions, 'listKeptFiles'> {
  readonly startedAtMs: number;
  readonly memory: BackupsMemory;
}
