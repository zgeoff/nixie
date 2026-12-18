import type { EventLog, WriteTransaction } from '../core-tier/types.ts';

// Gets the name of the loop whose work wrote the transaction, or null for any other writer.
export type CommitListener = (loop: string | null) => void;

export interface CommitWakes {
  // The log, which tells every listener of each transaction that appended or erased, once, after it
  // commits. A rollback, of the transaction or of the savepoint that appended, tells nobody.
  readonly watchLog: (log: EventLog) => EventLog;

  // Names the loop whose work opened this transaction. Call it before the transaction commits.
  readonly claim: (tx: WriteTransaction, loop: string) => void;

  // Keeps the loop's commits from the listeners until the returned release, which tells them once
  // when the loop committed anything.
  readonly hold: (loop: string) => () => void;

  // Returns what ends the listening.
  readonly listen: (listener: CommitListener) => () => void;
}
