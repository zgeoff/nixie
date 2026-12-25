import type { BackupSource, BackupsOptions, CheckOutcome } from '../types.ts';

// What the worker last saw, for the answers that never wait on the folder.
export interface BackupsMemory {
  // Null until something first asks, which is as nixie starts.
  startedAtMs: number | null;
  isLookGood: boolean;
  lastReceivedAtMs: number | null;
  lastCheck: CheckOutcome | null;

  // The user's time zone, or null before the first look.
  zone: string | null;
}

export interface RoundDeps
  extends BackupSource, Pick<BackupsOptions, 'listKeptFiles' | 'readZone'> {
  readonly startedAtMs: number;
  readonly memory: BackupsMemory;
}
