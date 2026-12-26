import type { KernelReadTx } from '../kernel-parts.ts';

const WAITING_STATES = ['asked', 'sending'] as const;
const PENDING_SENDS = ['queued', 'waiting-answer', 'attempting', 'working'] as const;

// The actions that wait for an answer or a send, one whose send ended unknown while its card waits on the
// user among them, and one whose send the user had tried again.
export function selectWaitingIDs(ktx: KernelReadTx) {
  return ktx.db
    .selectFrom('kernel_actions')
    .select('action_id')
    .where('state', 'in', WAITING_STATES)
    .unionAll(
      ktx.db.selectFrom('kernel_sends').select('action_id').where('state', 'in', PENDING_SENDS),
    )
    .unionAll(
      ktx.db.selectFrom('kernel_questions').select('action_id').where('state', '=', 'open'),
    );
}
