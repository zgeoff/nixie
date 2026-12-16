import type { OwnedOperation } from '../host/collect-operations.ts';
import type { Actor, CallContext, WriteTx } from '../types.ts';
import type { PrepareAccess } from './run-prepare.ts';

type TransactAs = <T>(actor: Actor, feature: string | null, work: (tx: WriteTx) => T) => T;

// Each read is a transaction of its own as the call's actor, in its feature's scope. Only the reads
// of a WriteTx pass through.
export function buildPrepareAccess(
  transactAs: TransactAs,
  actor: Actor,
  owned: OwnedOperation,
  context: CallContext,
): PrepareAccess {
  return {
    read: (work) =>
      transactAs(actor, owned.feature, (tx) =>
        work(
          Object.freeze({
            actor: tx.actor,
            nowMs: tx.nowMs,
            get: tx.get,
            all: tx.all,
            readPayload: tx.readPayload,
            readAttachment: tx.readAttachment,
          }),
        ),
      ),
    context,
  };
}
