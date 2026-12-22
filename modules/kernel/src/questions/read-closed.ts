import type { KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, LateNotice } from '../types.ts';

export type ClosedQuestion = NonNullable<LateNotice['question']>;

// The question about the action that closed last, and when the user approved the action, or null when
// none has closed. An answer about a send whose end is unknown approves nothing.
export async function readClosed(
  ktx: KernelReadTx,
  actionID: ActionID,
): Promise<ClosedQuestion | null> {
  const closed = await ktx.db
    .selectFrom('kernel_questions')
    .select(['short_id', 'choice', 'closed_at_ms'])
    .where('action_id', '=', actionID)
    .where('closed_at_ms', 'is not', null)
    .orderBy('closed_at_ms', 'desc')
    .orderBy('raised_at_ms', 'desc')
    .execute();

  const [latest] = closed;

  if (latest === undefined) {
    return null;
  }

  const approvedAtMs = closed.find((row) => row.choice === 'approve')?.closed_at_ms ?? null;

  return { shortID: latest.short_id, ...(approvedAtMs === null ? {} : { approvedAtMs }) };
}
