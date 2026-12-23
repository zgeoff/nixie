import { parseOrNull } from '../act/parse-or-null.ts';
import { readSubjectEvents } from '../act/read-subject-events.ts';
import type { EventEnvelope, EventLog } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, JudgedImpact } from '../types.ts';
import { isAsk } from './claim-question.ts';
import { parseQuestionPayload } from './parse-question-payload.ts';

export interface ApprovedCard {
  readonly byActorID: string | null;

  // The places the card named. A list that a forget erased, or that can't be read, names nothing.
  readonly contacts: JudgedImpact['contacts'];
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

  const answer =
    read.kind === 'present'
      ? parseOrNull(() => parseQuestionPayload('kernel.question-answered', read.payload))
      : null;

  return { byActorID: latest.byActorID, contacts: answer?.contacts ?? [] };
}
