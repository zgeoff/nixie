import { toTagged } from '@zgeoff/std';
import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelReadTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { selectWaitingIDs } from './select-waiting-ids.ts';
import type { EndedAction } from './types.ts';

// The actions that the subject caused and that have ended, in the order they started. A routine read is
// never one of them.
export async function readEndedActions(
  ktx: KernelReadTx,
  cause: SubjectRef,
): Promise<readonly EndedAction[]> {
  const rows = await ktx.db
    .selectFrom('kernel_actions')
    .innerJoin('kernel_action_causes', 'kernel_action_causes.action_id', 'kernel_actions.action_id')
    .leftJoin('kernel_sends', 'kernel_sends.action_id', 'kernel_actions.action_id')
    .select([
      'kernel_actions.action_id',
      'kernel_actions.operation',
      'kernel_actions.state',
      'kernel_sends.state as send_state',
    ])
    .where('kernel_action_causes.subject_type', '=', cause.type)
    .where('kernel_action_causes.subject_id', '=', cause.id)
    .where('kernel_actions.routine', '=', 0)
    .where('kernel_actions.state', '!=', 'preparing')
    .where('kernel_actions.action_id', 'not in', selectWaitingIDs(ktx))
    .orderBy('kernel_actions.started_seq')
    .execute();

  return rows.map((row) => ({
    id: toTagged<ActionID>(row.action_id),
    operation: row.operation,
    state: row.state,
    sendState: row.send_state,
  }));
}
