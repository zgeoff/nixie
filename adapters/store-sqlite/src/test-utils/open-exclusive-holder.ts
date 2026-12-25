import { Database } from 'bun:sqlite';

// A second connection that locks the store's whole file until close, as another program can, so no
// other connection reads it.
export function openExclusiveHolder(path: string): { readonly close: () => void } {
  const holder = new Database(path);

  try {
    // In a write-ahead log, an exclusive transaction alone still lets others read.
    holder.run('PRAGMA locking_mode = EXCLUSIVE');
    holder.run('BEGIN EXCLUSIVE');
  } catch (error) {
    holder.close();
    throw error;
  }

  return {
    close: () => {
      holder.close();
    },
  };
}
