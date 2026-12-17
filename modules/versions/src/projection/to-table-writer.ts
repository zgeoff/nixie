import type { Kysely } from 'kysely';
import invariant from 'tiny-invariant';

// The projection's table names are known only at run time, and Kysely's table maps are invariant,
// so the feature's typed transaction can't be narrowed by assignment. The guard checks the shape;
// each caller names the row type of the one table it writes.
export function toTableWriter<Row>(db: unknown): Kysely<Record<string, Row>> {
  invariant(isTableWriter<Row>(db), 'the versions projection writes through its own transaction');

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
