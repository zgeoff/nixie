import type { SubjectRef, WriteTransaction } from '../core-tier/types.ts';
import type { Commit, CommitListener, CommitWakes } from './types.ts';

const ERASED_KIND = 'events.erased';

interface Touched {
  readonly kinds: Set<string>;
  readonly subjectTypes: Set<string>;
}

export function createCommitWakes(): CommitWakes {
  const listeners = new Set<CommitListener>();

  // Every handle of one write shares its signal, so the signal names the transaction to a savepoint.
  const claims = new WeakMap<AbortSignal, string>();

  // Each held loop, and what its commits touched since its hold.
  const held = new Map<string, Touched>();

  const tellListeners = (commit: Commit): void => {
    for (const listener of listeners) {
      listener(commit);
    }
  };

  // Each append queues a hook of its own, since a savepoint that rolls back drops the hooks queued
  // in it, and with them what its appends touched.
  const queueTell = (tx: WriteTransaction, kind: string, subjectType: string | null): void => {
    const signal = tx.signal;

    tx.queueCommitHook(() => {
      const loop = claims.get(signal) ?? null;
      const holding = loop === null ? undefined : held.get(loop);

      if (holding === undefined) {
        const subjectTypes = subjectType === null ? [] : [subjectType];

        tellListeners({ loop, kinds: new Set([kind]), subjectTypes: new Set(subjectTypes) });

        return;
      }

      holding.kinds.add(kind);

      if (subjectType !== null) {
        holding.subjectTypes.add(subjectType);
      }
    });
  };

  return {
    watchLog: (log) => ({
      ...log,
      append: async (tx, draft) => {
        const envelope = await log.append(tx, draft);

        queueTell(tx, draft.kind, draft.subject.type);

        return envelope;
      },
      erase: async (tx, target, by) => {
        const erased = await log.erase(tx, target, by);

        if (erased.erasedEventIDs.length > 0) {
          queueTell(tx, ERASED_KIND, pickSubjectType(target));
        }

        return erased;
      },
      eraseQuotes: async (tx, subject, by) => {
        const erased = await log.eraseQuotes(tx, subject, by);

        if (erased.erasedEventIDs.length > 0) {
          queueTell(tx, ERASED_KIND, subject.type);
        }

        return erased;
      },
    }),
    claim: (tx, loop) => {
      claims.set(tx.signal, loop);
    },
    hold: (loop) => {
      held.set(loop, { kinds: new Set(), subjectTypes: new Set() });

      return () => {
        const touched = held.get(loop);

        held.delete(loop);

        if (touched !== undefined && touched.kinds.size > 0) {
          tellListeners({ loop, ...touched });
        }
      };
    },
    listen: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function pickSubjectType(target: { readonly eventID: string } | { readonly subject: SubjectRef }) {
  return 'subject' in target ? target.subject.type : null;
}
