import type { TasksContext } from '@heynixie/tasks/task';
import type { Kysely } from 'kysely';
import type { ActionRow } from '../types';
import { actionSettlers } from './action-settlers';

// Whether a feature's settler says the open attempt of the action never reached its provider
export async function probeNotReached(
  context: Pick<TasksContext, 'log'>,
  db: Kysely<unknown>,
  action: Pick<ActionRow, 'action_id' | 'task_id' | 'tool' | 'attempt_count'>,
): Promise<boolean> {
  for (const settler of actionSettlers.list()) {
    const isNotReached = await settler.probeNotReached(context.log, db, {
      actionID: action.action_id,
      taskID: action.task_id,
      tool: action.tool,
      attempt: action.attempt_count,
    });

    if (isNotReached) {
      return true;
    }
  }

  return false;
}
