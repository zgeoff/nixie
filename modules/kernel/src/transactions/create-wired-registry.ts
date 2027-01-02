import type { ReadTransaction, SubjectRef, WriteTransaction } from '../core-tier/types.ts';
import { wiredKey } from '../feature-kit/wired-key.ts';
import type { ActionID, WiredRead, WiredTx } from '../types.ts';

// Who holds a wired transaction and when, and, inside an action, the lists its reads and writes go
// to, so a port the caller wires through acts as the caller.
export interface WiredFacts {
  readonly actorID: string;
  readonly nowMs: number;
  readonly reads: SubjectRef[] | null;
  readonly writes: SubjectRef[] | null;

  // The IDs of the events that the operation or a port appended of the kinds it names in its own
  // recordsUse, which the action may leave although its impact says that it changes nothing. null
  // outside an action.
  readonly recorded: Set<string> | null;

  // The subjects that the operation or a port forgot, or null outside an apply.
  readonly forgotten: SubjectRef[] | null;

  // The action that is still to give its result, which a port may not forget; null outside one.
  readonly actionID: ActionID | null;
}

export interface WiredRegistry {
  readonly wireWrite: (tx: WriteTransaction, facts?: WiredFacts) => WiredTx;
  readonly wireRead: (tx: ReadTransaction, facts?: WiredFacts) => WiredRead;
  readonly readWrite: (wired: WiredTx) => WriteTransaction;
  readonly readRead: (wired: WiredRead) => ReadTransaction;

  // null for a transaction the kernel wired for itself.
  readonly readFacts: (wired: WiredRead) => WiredFacts | null;
}

// A feature passes an opaque token to a wired port; only the host that made it can turn it back
// into the store transaction, so a port runs inside its caller's transaction and nowhere else.
export function createWiredRegistry(
  readInstalled: WiredRead['readInstalled'],
  features: ReadonlySet<string>,
): WiredRegistry {
  const hasFeature = (name: string) => features.has(name);

  const writes = new WeakMap<WiredRead, WriteTransaction>();
  const reads = new WeakMap<WiredRead, ReadTransaction>();
  const facts = new WeakMap<WiredRead, WiredFacts>();

  return {
    wireWrite: (tx, held) => {
      const wired: WiredTx = Object.freeze({
        [wiredKey]: 'write',
        readInstalled,
        hasFeature,
      } as const);

      writes.set(wired, tx);
      reads.set(wired, tx);

      if (held !== undefined) {
        facts.set(wired, held);
      }

      return wired;
    },
    wireRead: (tx, held) => {
      const wired: WiredRead = Object.freeze({
        [wiredKey]: 'read',
        readInstalled,
        hasFeature,
      } as const);

      reads.set(wired, tx);

      if (held !== undefined) {
        facts.set(wired, held);
      }

      return wired;
    },
    readFacts: (wired) => facts.get(wired) ?? null,
    readWrite: (wired) => {
      const tx = writes.get(wired);

      if (tx === undefined) {
        throw new Error('a wired port was called with a transaction this host did not open');
      }

      return tx;
    },
    readRead: (wired) => {
      const tx = reads.get(wired);

      if (tx === undefined) {
        throw new Error('a wired port was called with a transaction this host did not open');
      }

      return tx;
    },
  };
}
