import { z } from 'zod';
import type { EventLog } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, JudgedImpact } from '../types.ts';

const CONTACT = z.object({ origin: z.string(), within: z.string().nullable() });

const CONTACTS = z.object({
  contacts: z.union([z.literal('any'), z.array(CONTACT)]),
  destination: z.unknown().optional(),
});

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

    const parsed = read.kind === 'present' ? CONTACTS.safeParse(read.payload) : null;

    if (parsed?.success !== true) {
      return null;
    }

    if (parsed.data.destination === undefined) {
      return parsed.data.contacts;
    }
  }

  return null;
}
