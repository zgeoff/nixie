import type { EventLog } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, JudgedImpact } from '../types.ts';
import { ACTION_RULED } from './constants.ts';
import { parseActionPayload } from './parse-action-payload.ts';
import { parseOrNull } from './parse-or-null.ts';

// The contacts of the action's latest ruling, leaving out a place that an attempt found. Null for a
// ruling an older nixie wrote, which kept none, and once a forget erased them.
export async function readRuledContacts(
  ktx: KernelReadTx | KernelWriteTx,
  log: EventLog,
  actionID: ActionID,
): Promise<JudgedImpact['contacts'] | null> {
  const rows = await ktx.db
    .selectFrom('kernel_rulings')
    .select('event_id')
    .where('action_id', '=', actionID)
    .orderBy('position', 'desc')
    .execute();

  for (const row of rows) {
    const read = await log.readPayload(ktx.tx, row.event_id);

    const ruled =
      read.kind === 'present'
        ? parseOrNull(() => parseActionPayload(ACTION_RULED, read.payload))
        : null;

    if (ruled?.contacts === undefined) {
      return null;
    }

    if (ruled.destination === undefined) {
      return ruled.contacts;
    }
  }

  return null;
}
