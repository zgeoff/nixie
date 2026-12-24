import type { EventLog } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { ACTION_SETTLED } from './constants.ts';

// Whether a forget took the action, or only a result because the action opened what was forgotten.
// Either way, nothing it still brings back may be kept. It reads each result, because a send that was
// out during the forget records its end after the one that was erased.
export async function readIsActionForgotten(
  log: EventLog,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<boolean> {
  const action = { type: 'kernel.action', id: actionID };

  const linked = await log.traceCopies(ktx.tx, action);

  const settledIDs = linked.events
    .filter((event) => event.kind === ACTION_SETTLED)
    .map((event) => event.eventID);

  const results = await log.readPayloads(ktx.tx, settledIDs);

  if ([...results.values()].some((read) => read.kind === 'erased' && read.why !== 'expiry')) {
    return true;
  }

  return log.readIsErased(ktx.tx, action);
}
