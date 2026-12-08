import type { TasksContext } from '@heynixie/tasks/task';
import type { Kysely } from 'kysely';
import type { ActionRow } from '../types';
import { actionSettlers } from './action-settlers';

// Whether a feature's settler settles the open attempt of the action with no question to the user
export async function probeUnconfirmed(
  context: Pick<TasksContext, 'log'>,
  db: Kysely<unknown>,
  action: Pick<ActionRow, 'action_id' | 'task_id' | 'tool' | 'attempt_count'>,
): Promise<boolean> {
  for (const settler of actionSettlers.list()) {
    const isUnconfirmed = await settler.probeUnconfirmed(context.log, db, {
      actionID: action.action_id,
      taskID: action.task_id,
      tool: action.tool,
      attempt: action.attempt_count,
    });

    if (isUnconfirmed) {
      return true;
    }
  }

  return false;
}
