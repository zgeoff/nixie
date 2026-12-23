import { readSubjectEvents } from '../../act/read-subject-events.ts';
import type { KernelReadTx, KernelWriteTx } from '../../kernel-parts.ts';
import { parseStoredContacts } from '../../places/parse-stored-contacts.ts';
import type { JudgedImpact } from '../../types.ts';
import type { SendRow, SendsDeps } from '../types.ts';

// The contacts on the card that the user approved last for the send, or null when nobody approved
// one, or an older nixie kept no list of them, whose approval covers where the send goes now.
export async function readApprovedContacts(
  ktx: KernelReadTx | KernelWriteTx,
  deps: Pick<SendsDeps, 'context'>,
  row: SendRow,
): Promise<JudgedImpact['contacts'] | null> {
  if (row.answered_at_ms === null) {
    return null;
  }

  const log = deps.context.log;

  const events = await readSubjectEvents(log, ktx.tx, { type: 'kernel.send', id: row.send_id });

  // The rules asked before an attempt, and the user approved that card.
  for (const event of events.filter((sent) => sent.kind === 'kernel.send-answered').toReversed()) {
    const read = await log.readPayload(ktx.tx, event.eventID);

    const contacts = parseStoredContacts(read);

    if (contacts !== null) {
      return contacts;
    }
  }

  // The user approved the action itself, whose card was current when the answer was first judged.
  const answered = await ktx.db
    .selectFrom('kernel_rulings')
    .select('event_id')
    .where('action_id', '=', row.action_id)
    .where('check', '=', 'answer')
    .where('phase', '=', 'before-prepare')
    .where('ruling', '!=', 'deny')
    .orderBy('position', 'desc')
    .executeTakeFirst();

  if (answered === undefined) {
    return null;
  }

  const read = await log.readPayload(ktx.tx, answered.event_id);

  return parseStoredContacts(read);
}
