import { readSubjectEvents } from '../../act/read-subject-events.ts';
import type { EventEnvelope } from '../../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../../kernel-parts.ts';
import { isAsk } from '../../questions/claim-question.ts';
import { parseQuestionPayload } from '../../questions/parse-question-payload.ts';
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

  const questions = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('action_id', '=', row.action_id)
    .where('state', '=', 'answered')
    .where('choice', '=', 'approve')
    .execute();

  let latest: EventEnvelope | null = null;

  // What an attempt asked names no place, so its answer approves none.
  for (const question of questions.filter((asked) => !isAsk(asked))) {
    const subject = { type: 'kernel.question', id: question.question_id } as const;

    const events = await readSubjectEvents(log, ktx.tx, subject);

    const answered = events.find((event) => event.kind === 'kernel.question-answered');

    if (answered !== undefined && answered.seq > (latest?.seq ?? 0)) {
      latest = answered;
    }
  }

  if (latest === null) {
    return null;
  }

  const read = await log.readPayload(ktx.tx, latest.eventID);

  // Nobody can say any more what a forgotten list named, so it covers nothing.
  return read.kind === 'present'
    ? (parseQuestionPayload('kernel.question-answered', read.payload).contacts ?? null)
    : [];
}
