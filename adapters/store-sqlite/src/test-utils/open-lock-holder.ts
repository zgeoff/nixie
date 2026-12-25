import { Database } from 'bun:sqlite';

// A second connection that locks the store until close, as another program can. It keeps every other
// connection out of the whole store, or only from writing to it.
export function openLockHolder(
  path: string,
  locks: 'whole-store' | 'writes',
): { readonly close: () => void } {
  const holder = new Database(path);

  try {
    // In a write-ahead log, an exclusive transaction alone still lets others read.
    if (locks === 'whole-store') {
      holder.run('PRAGMA locking_mode = EXCLUSIVE');
    }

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
