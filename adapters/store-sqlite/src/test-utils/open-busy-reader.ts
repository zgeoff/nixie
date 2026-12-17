import { Database } from 'bun:sqlite';

// A second, read-only connection that holds a read transaction on the store's file until release,
// so a test can make scrub meet a reader that keeps the write-ahead log in use.
export function openBusyReader(path: string): { readonly release: () => void } {
  const reader = new Database(path, { readonly: true });

  try {
    reader.run('BEGIN');
    reader.query('SELECT count(*) FROM sqlite_schema').get();
  } catch (error) {
    reader.close();
    throw error;
  }

  return {
    release: () => {
      reader.run('ROLLBACK');
      reader.close();
    },
  };
}
