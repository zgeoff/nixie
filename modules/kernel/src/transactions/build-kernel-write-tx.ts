import type { EventLog, Owner, ReadTransaction, WriteTransaction } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import type { IDSource, WiredTx } from '../types.ts';
import { mintShortID } from './mint-short-id.ts';

export interface KernelTxScope {
  readonly owner: Owner<KernelTables>;
  readonly log: EventLog;
  readonly ids: IDSource;
  readonly actorID: string;
  readonly nowMs: number;
  readonly shortIDPrefixes: ReadonlyMap<string, string>;
  readonly wire: (tx: WriteTransaction) => WiredTx;
  readonly scrubText: (text: string) => string;
}

// The kernel writes its own tables the way a feature does: only by appending kernel events, whose
// projections change the tables in the same transaction.
export function buildKernelWriteTx(tx: WriteTransaction, scope: KernelTxScope): KernelWriteTx {
  return {
    tx,
    db: scope.owner.toTables(tx),
    nowMs: scope.nowMs,
    append: async (event) => {
      const shortID = await mintShortID(tx, scope, event.subject);

      return scope.log.append(tx, {
        ...event,
        payload: event.payload ?? {},
        eventID: scope.ids.uuid(),
        atMs: scope.nowMs,
        actorID: scope.actorID,
        shortID,
      });
    },
    newID: () => scope.ids.uuid(),
    afterCommit: (hook) => {
      tx.queueCommitHook(hook);
    },
    wired: scope.wire(tx),
    wire: scope.wire,
    scrubText: scope.scrubText,
  };
}

export function buildKernelReadTx(
  tx: ReadTransaction,
  scope: Pick<KernelTxScope, 'owner' | 'nowMs'>,
): KernelReadTx {
  return { tx, db: scope.owner.toTables(tx), nowMs: scope.nowMs };
}
