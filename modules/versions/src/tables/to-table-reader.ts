import type { ReadDb } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

// A versioned type's table names are known only at run time, and Kysely's table maps are invariant,
// so the feature's typed handle can't be narrowed by assignment. The guard checks the handle's shape;
// each caller names the row type of the one table it reads.
export function toTableReader<Row>(db: unknown): ReadDb<Record<string, Row>> {
  invariant(isTableReader<Row>(db), 'versions reads through the transaction the kernel handed out');

  return db;
}

function isTableReader<Row>(db: unknown): db is ReadDb<Record<string, Row>> {
  return (
    typeof db === 'object' &&
    db !== null &&
    'selectFrom' in db &&
    typeof db.selectFrom === 'function'
  );
}
