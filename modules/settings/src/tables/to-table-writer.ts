import type { Kysely } from 'kysely';
import invariant from 'tiny-invariant';

// As the reader: the names are known only at run time. Each caller names the row type of the one
// table it writes.
export function toTableWriter<Row>(db: unknown): Kysely<Record<string, Row>> {
  invariant(isTableWriter<Row>(db), 'the settings projection writes through its own transaction');

  return db;
}

function isTableWriter<Row>(db: unknown): db is Kysely<Record<string, Row>> {
  return (
    typeof db === 'object' &&
    db !== null &&
    'insertInto' in db &&
    typeof db.insertInto === 'function'
  );
}
