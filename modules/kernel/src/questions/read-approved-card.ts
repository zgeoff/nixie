import { readSubjectEvents } from '../act/read-subject-events.ts';
import type { EventEnvelope, EventLog } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { parseStoredContacts } from '../places/parse-stored-contacts.ts';
import type { ActionID, JudgedImpact } from '../types.ts';
import { isAsk } from './claim-question.ts';

export interface ApprovedCard {
  readonly byActorID: string | null;

  // The places the card named, or null for an answer that an older nixie kept with no list. A list
  // that a forget erased names nothing.
  readonly contacts: JudgedImpact['contacts'] | null;
}

// The card of the action that somebody approved last, or null when nobody approved one.
export async function readApprovedCard(
  ktx: KernelReadTx | KernelWriteTx,
  log: EventLog,
  actionID: ActionID,
): Promise<ApprovedCard | null> {
  const questions = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('action_id', '=', actionID)
    .where('state', '=', 'answered')
    .where('choice', '=', 'approve')
    .execute();

  let latest: { readonly event: EventEnvelope; readonly byActorID: string | null } | null = null;

  // What an attempt asked names no place, so its answer approves none.
  for (const question of questions.filter((asked) => !isAsk(asked))) {
    const subject = { type: 'kernel.question', id: question.question_id } as const;

    const events = await readSubjectEvents(log, ktx.tx, subject);

    const answered = events.find((event) => event.kind === 'kernel.question-answered');

    if (answered !== undefined && answered.seq > (latest?.event.seq ?? 0)) {
      latest = { event: answered, byActorID: question.answered_by };
    }
  }

  if (latest === null) {
    return null;
  }

  const read = await log.readPayload(ktx.tx, latest.event.eventID);

  return {
    byActorID: latest.byActorID,
    contacts: read.kind === 'present' ? parseStoredContacts(read) : [],
  };
}
