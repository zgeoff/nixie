import type { EventLog, WriteTransaction } from '../core-tier/types.ts';

// Gets the name of the loop whose pass wrote the transaction, or null for any other writer.
export type CommitListener = (loop: string | null) => void;

export interface CommitWakes {
  // The log, which tells every listener of each transaction that appended or erased, once, after it
  // commits. A rollback, of the transaction or of the savepoint that appended, tells nobody.
  readonly watchLog: (log: EventLog) => EventLog;

  // Names the loop whose pass opened this transaction. Call it before the transaction commits.
  readonly claim: (tx: WriteTransaction, loop: string) => void;

  // Returns what ends the listening.
  readonly listen: (listener: CommitListener) => () => void;
}

export function createCommitWakes(): CommitWakes {
  const listeners = new Set<CommitListener>();

  // Every handle of one write shares its signal, so the signal names the transaction to a savepoint.
  const claims = new WeakMap<AbortSignal, string>();
  const told = new WeakSet<AbortSignal>();

  // Each append queues a hook, since a savepoint that rolls back drops the hooks queued in it.
  const queueTell = (tx: WriteTransaction): void => {
    const signal = tx.signal;

    tx.queueCommitHook(() => {
      if (told.has(signal)) {
        return;
      }

      told.add(signal);

      for (const listener of listeners) {
        listener(claims.get(signal) ?? null);
      }
    });
  };

  return {
    watchLog: (log) => ({
      ...log,
      append: async (tx, draft) => {
        const envelope = await log.append(tx, draft);

        queueTell(tx);

        return envelope;
      },
      erase: async (tx, target, by) => {
        const erased = await log.erase(tx, target, by);

        if (erased.erasedEventIDs.length > 0) {
          queueTell(tx);
        }

        return erased;
      },
    }),
    claim: (tx, loop) => {
      claims.set(tx.signal, loop);
    },
    listen: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}
