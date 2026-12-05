import type { Transaction } from 'kysely';

interface PendingRecords {
  count: number;
}

// How many records each open write transaction has written. A transaction that rolls back never
// reads its count, and the count goes with the transaction.
const pendingByTransaction = new WeakMap<Transaction<unknown>, PendingRecords>();

export const pendingRecords = {
  open: (tx: Transaction<unknown>): PendingRecords => {
    const pending = { count: 0 };

    pendingByTransaction.set(tx, pending);

    return pending;
  },
  read: (tx: Transaction<unknown>): PendingRecords | undefined => pendingByTransaction.get(tx),
};
