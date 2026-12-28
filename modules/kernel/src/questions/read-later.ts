import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, LateNotice } from '../types.ts';
import { parseQuestionPayload } from './parse-question-payload.ts';

export type PutOff = Omit<NonNullable<LateNotice['later']>, 'isBack'>;

// When and why the user put the action's open question off, or null.
export async function readLater(
  ktx: KernelReadTx,
  context: KernelContext,
  actionID: ActionID,
): Promise<PutOff | null> {
  const row = await ktx.db
    .selectFrom('kernel_questions')
    .select(['short_id', 'later_until_ms', 'later_event_id'])
    .where('action_id', '=', actionID)
    .where('state', '=', 'open')
    .executeTakeFirst();

  if (row === undefined || row.later_until_ms === null || row.later_event_id === null) {
    return null;
  }

  const read = await context.log.readPayload(ktx.tx, row.later_event_id);

  // The asker still hears when the question comes back even if the note is unavailable.
  const payload =
    read.kind === 'present' ? parseQuestionPayload('kernel.question-put-off', read.payload) : {};

  return {
    shortID: row.short_id,
    untilMs: row.later_until_ms,
    ...(payload.note === undefined ? {} : { note: payload.note }),
  };
}
