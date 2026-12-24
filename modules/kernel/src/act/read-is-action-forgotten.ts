import type { EventLog } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';

// Whether a forget took the action, or only its result because the action opened what was forgotten.
// Either way, nothing it still brings back may be kept.
export async function readIsActionForgotten(
  log: EventLog,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<boolean> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('settled_event_id')
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  const settledID = row?.settled_event_id ?? null;
  const settled = settledID === null ? null : await log.readPayload(ktx.tx, settledID);

  if (settled?.kind === 'erased' && settled.why !== 'expiry') {
    return true;
  }

  return log.readIsErased(ktx.tx, { type: 'kernel.action', id: actionID });
}
