import { Database } from 'bun:sqlite';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { COPY_FILES } from '../write-store-copy.ts';

// Deletes the key of the first event of the kind from a backup's keys, and leaves the backup's data and
// marks as they are, as damage to that one file could.
export function seedLostCopyKey(folder: string, kind: string): void {
  using data = new Database(join(folder, COPY_FILES.data), { readonly: true });

  const found = data
    .query('select key_id from events_log where kind = ? order by seq limit 1')
    .values(kind);

  using keys = new Database(join(folder, COPY_FILES.apart));

  const removed = keys.run('delete from events_keys where key_id = ?', [String(found[0]?.[0])]);

  invariant(removed.changes === 1, `the backup held the key of a ${kind} event`);
}
