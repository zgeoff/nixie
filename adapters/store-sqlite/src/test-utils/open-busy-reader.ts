import { Database } from 'bun:sqlite';

// A second, read-only connection that holds a read transaction on the store's file until release,
// so a test can make scrub meet a reader that keeps the write-ahead log in use. A second release
// does nothing, so a test can release early and again in its cleanup.
export function openBusyReader(path: string): { readonly release: () => void } {
  const reader = new Database(path, { readonly: true });

  try {
    reader.run('BEGIN');
    reader.query('SELECT count(*) FROM sqlite_schema').get();
  } catch (error) {
    reader.close();
    throw error;
  }

  let isReleased = false;

  return {
    release: () => {
      if (isReleased) {
        return;
      }

      isReleased = true;

      try {
        reader.run('ROLLBACK');
      } finally {
        reader.close();
      }
    },
  };
}
