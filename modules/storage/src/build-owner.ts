import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { toTypedTables } from './to-typed-tables.ts';
import { transactionStates } from './transaction-states.ts';
import type { Migration, Owner, ReadTransaction, TableShapes } from './types.ts';

// The table boundary is the type: toTables gives the transaction typed over this owner's tables
// only. Kysely itself refuses a handle used after its transaction ended.
export function buildOwner<Tables extends TableShapes<Tables>>(
  name: string,
  migrations: readonly Migration[],
): Owner<Tables> {
  return {
    name,
    migrations,
    toTables: (tx: ReadTransaction): Transaction<Tables> => {
      const state = transactionStates.get(tx);

      invariant(state !== undefined, 'toTables takes a transaction that storage handed out');

      return toTypedTables<Tables>(state.transaction);
    },
  };
}
