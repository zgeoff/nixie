import { formatStoreState } from './format-store-state.ts';
import type { RefusedRestore } from './types.ts';

export interface UnreadableBackup {
  // The backup, or the file of it, that can't be read.
  readonly what: string;
  readonly reason: string;
  readonly dataPath: string;
  readonly hasLive: boolean;
}

export function buildUnreadableRefusal(unreadable: UnreadableBackup): RefusedRestore {
  const state = formatStoreState(unreadable.dataPath, unreadable.hasLive);

  return {
    kind: 'refused',
    reason: 'backup-unreadable',
    detail: `${unreadable.what} can't be read: ${unreadable.reason}; nothing was restored, and ${state}. Put that right, such as by letting this user read the folder and its files, then run the restore again`,
  };
}
