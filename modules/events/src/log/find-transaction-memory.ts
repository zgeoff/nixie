import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import type { LedgerEntry } from '../projections/types.ts';
import type { KeyRing } from '../types.ts';

// What the log has already read in one write transaction and no statement of it has changed since.
export interface TransactionMemory {
  readonly matchedKeyRings: Set<KeyRing>;
  ledger: readonly LedgerEntry[] | null;

  // Set once the transaction changes the key check or the ledger. A savepoint that rolls back undoes
  // such a change unseen, so nothing is remembered from then on.
  isStopped: boolean;
}

// Undefined in a read transaction, and in a write that has stopped remembering. Look it up again
// after each await, because other work of the same transaction can stop it meanwhile.
export function findTransactionMemory(tx: ReadTransaction): TransactionMemory | undefined {
  if (!isWriteTransaction(tx)) {
    return undefined;
  }

  const memory = getMemory(tx);

  return memory.isStopped ? undefined : memory;
}

// Call it before the first statement that changes the key check or the ledger.
export function stopTransactionMemory(tx: WriteTransaction): void {
  getMemory(tx).isStopped = true;
}

function isWriteTransaction(tx: ReadTransaction): tx is WriteTransaction {
  return 'signal' in tx;
}

// Every handle of one write shares its signal, so the signal names the transaction to a savepoint,
// and every log open on the store meets the same memory.
const memories = new WeakMap<AbortSignal, TransactionMemory>();

function getMemory(tx: WriteTransaction): TransactionMemory {
  const known = memories.get(tx.signal);

  if (known !== undefined) {
    return known;
  }

  const memory: TransactionMemory = { matchedKeyRings: new Set(), ledger: null, isStopped: false };

  memories.set(tx.signal, memory);

  return memory;
}
