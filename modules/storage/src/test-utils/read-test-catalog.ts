import invariant from 'tiny-invariant';
import { readCatalog } from '../migrations/read-catalog.ts';
import { transactionStates } from '../transaction-states.ts';
import type { CatalogEntry, Store } from '../types.ts';

// Every schema object an owner created, for a test that checks what a migration left behind.
export function readTestCatalog(store: Store): Promise<CatalogEntry[]> {
  return store.withReadTransaction((tx) => {
    const state = transactionStates.get(tx);

    invariant(state !== undefined, 'the store handed out a transaction it does not know');

    return readCatalog(state.transaction);
  });
}
