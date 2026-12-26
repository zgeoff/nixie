import { readIsActionForgotten } from '../act/read-is-action-forgotten.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';

export interface AskedAction {
  // The feature that the action must belong to.
  readonly feature: string;
  readonly actionID: ActionID;
}

interface DoneAction {
  readonly actorID: string;
}

// The feature's own action that ended as done and that nobody has forgotten, or null for any other.
export async function readDoneAction(
  ktx: KernelReadTx,
  context: Pick<KernelContext, 'log' | 'operations'>,
  asked: AskedAction,
): Promise<DoneAction | null> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['actor_id', 'operation', 'state'])
    .where('action_id', '=', asked.actionID)
    .executeTakeFirst();

  if (row?.state !== 'done' || context.operations.get(row.operation)?.feature !== asked.feature) {
    return null;
  }

  const isForgotten = await readIsActionForgotten(context.log, ktx, asked.actionID);

  return isForgotten ? null : { actorID: row.actor_id };
}
