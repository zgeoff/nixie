import type { KernelReadTx } from '../../kernel-parts.ts';
import type { SendRow } from '../types.ts';

// Each send that goes on, in the order the worker starts them: one with an attempt under way or an
// answer to wait for, and one with a next attempt.
export function readOpenRows(ktx: KernelReadTx): Promise<readonly SendRow[]> {
  return ktx.db
    .selectFrom('kernel_sends')
    .selectAll()
    .where((eb) =>
      eb.or([
        eb('state', 'in', ['attempting', 'waiting-answer']),
        eb('next_attempt_at_ms', 'is not', null),
      ]),
    )
    .orderBy('next_attempt_at_ms')
    .orderBy('queued_at_ms')
    .orderBy('send_id')
    .execute();
}
