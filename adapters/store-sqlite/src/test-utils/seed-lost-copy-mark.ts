import { Database } from 'bun:sqlite';
import invariant from 'tiny-invariant';

// Empties the mark of a store restored from a copy, and leaves its table, as damage to the file could.
export function seedLostCopyMark(storePath: string): void {
  using store = new Database(storePath);

  const removed = store.run('delete from storage_copy');

  invariant(removed.changes === 1, 'the store held the mark of a copy');
}
