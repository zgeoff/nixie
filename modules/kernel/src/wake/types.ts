import type { EventLog, WriteTransaction } from '../core-tier/types.ts';

// What one committed append or erase touched, or every commit of a held loop since its hold, and
// the loop whose work wrote it, or null for any other writer.
export interface Commit {
  readonly loop: string | null;
  readonly kinds: ReadonlySet<string>;
  readonly subjectTypes: ReadonlySet<string>;

  // Only the types forgotten, excluding expired and dropped records.
  readonly forgottenTypes: ReadonlySet<string>;
}

export type CommitListener = (commit: Commit) => void;

export interface CommitWakes {
  // The log, which tells every listener once for each append or erase, after its transaction
  // commits, with the kind it appended and the subject types it appended or erased. A rollback, of
  // the transaction or of the savepoint that appended, tells nobody of what it dropped.
  readonly watchLog: (log: EventLog) => EventLog;

  // Names the loop whose work opened this transaction. Call it before the transaction commits.
  readonly claim: (tx: WriteTransaction, loop: string) => void;

  // Keeps the loop's commits from the listeners until the returned release, which tells them once,
  // with everything those commits touched, when the loop committed anything.
  readonly hold: (loop: string) => () => void;

  // Returns what ends the listening.
  readonly listen: (listener: CommitListener) => () => void;
}
