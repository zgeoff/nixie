import type { Transaction } from 'kysely';
import type { ReadTransaction } from './types.ts';

// The commit hooks of a write transaction or one savepoint inside it.
export interface Frame {
  readonly hooks: (() => void)[];
  isEnded: boolean;

  // True while a savepoint opened on this frame runs. The frame then refuses another savepoint and
  // a hook, which belong on the open savepoint's handle.
  hasOpenSavepoint: boolean;

  // Set on the frame of a covering savepoint: the first error a joined write threw, so the
  // savepoint rolls back at its end even when work caught it.
  readonly cover: { failure: { readonly error: unknown } | null } | null;
}

export interface TransactionState {
  readonly transaction: Transaction<unknown>;

  // Undefined for a read transaction, which has no hooks or savepoints.
  readonly frame?: Frame;
}

// The Kysely transaction behind each handle storage gave out. Only storage reads it.
export const transactionStates = new WeakMap<ReadTransaction, TransactionState>();
