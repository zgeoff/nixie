import type { Transaction } from 'kysely';
import type { RecordKind } from '../types';

interface PendingRecords {
  readonly kinds: Set<RecordKind>;
  readonly threads: Set<string>;
}

// The kinds and threads of the records each open write transaction has written. A transaction that
// rolls back never reads them, and they go with the transaction.
const pendingByTransaction = new WeakMap<Transaction<unknown>, PendingRecords>();

export const pendingRecords = {
  open: (tx: Transaction<unknown>): PendingRecords => {
    const pending = { kinds: new Set<RecordKind>(), threads: new Set<string>() };

    pendingByTransaction.set(tx, pending);

    return pending;
  },
  read: (tx: Transaction<unknown>): PendingRecords | undefined => pendingByTransaction.get(tx),
};
