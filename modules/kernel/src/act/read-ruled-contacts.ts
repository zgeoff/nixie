import type { EventLog } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { parseStoredContacts } from '../places/parse-stored-contacts.ts';
import type { ActionID, JudgedImpact } from '../types.ts';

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

    if (read.kind !== 'present' || read.payload['destination'] === undefined) {
      return parseStoredContacts(read);
    }
  }

  return null;
}
