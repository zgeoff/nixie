import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

export interface PutOff {
  readonly shortID: string;
  readonly untilMs: number;
  readonly note?: string;
}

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

  return {
    shortID: row.short_id,
    untilMs: row.later_until_ms,
    ...(read.kind === 'present' ? QUESTION_SCHEMAS.laterPayload.parse(read.payload) : {}),
  };
}
