import type { Impact } from '@heynixie/kernel';

export const BACKUP_SET_SUBJECT_TYPE = 'backups.set';

// How often the worker looks at the folder it shares with the backup job.
export const LOOK_EVERY_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_CHECK_EVERY_MS = 30 * DAY_MS;
export const DEFAULT_CHECK_RETRY_MS = DAY_MS;

// The deployment chose where backups go, so asking for one now changes only when it is made.
export const ASKS_FOR_BACKUP: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const READS_BACKUPS: Impact = { ...ASKS_FOR_BACKUP, changesData: false };
