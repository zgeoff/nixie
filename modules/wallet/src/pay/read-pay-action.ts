import type { ActionsTables } from '@heynixie/actions';
import type { WalletContext } from '../types';

export interface PayAction {
  readonly taskID: string;

  // 'lift' for an action that a rule's lift passed, or the ID of the approval that let it through;
  // an approved action takes the ID of the proposal that was approved
  readonly approval: string;
}

export async function readPayAction(
  context: WalletContext,
  actionID: string,
): Promise<PayAction | null> {
  const row = await context.log.writer.db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select(['task_id', 'is_approved'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  return row === undefined
    ? null
    : { taskID: row.task_id, approval: row.is_approved === 1 ? actionID : 'lift' };
}
