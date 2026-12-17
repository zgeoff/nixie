import type { Transaction } from 'kysely';
import type { TableShapes } from './types.ts';

// Kysely's $extendTables wants an index signature that an interface lacks; this constraint accepts an
// interface and still refuses a table that isn't an object.
export function toTypedTables<Tables extends TableShapes<Tables>>(
  transaction: Transaction<unknown>,
): Transaction<Tables> {
  return transaction.$extendTables<Tables>();
}
