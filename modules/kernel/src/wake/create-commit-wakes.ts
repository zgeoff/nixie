import type { WriteTransaction } from '../core-tier/types.ts';
import type { CommitListener, CommitWakes } from './types.ts';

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
