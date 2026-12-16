import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '../open-sqlite-store.ts';

// Opens the store for a test that needs it open, and throws when it is locked or unreadable.
export function openTestStore(path: string): Store {
  const opened = openSqliteStore(path);

  if (opened.kind !== 'opened') {
    throw new Error(`the store did not open: ${opened.kind}`);
  }

  return opened.store;
}
