import type { WriteGuard } from '@heynixie/log/records';
import { readEntryByAccount } from '../store/read-entry-by-account';

// A guard that passes only while the entry is at the version the caller approved. It reads the
// version inside the write's own transaction, so an edit that landed while the caller worked makes
// the write refuse instead of overwriting the edit.
export function makeVersionGuard(account: string, version: number): WriteGuard {
  return async (tx) => {
    const entry = await readEntryByAccount(tx, account);

    return entry !== undefined && entry.version === version;
  };
}
