import type { Kysely } from 'kysely';
import type { ActionsTables } from '../types';
import type { SettledAttempt } from './action-settlers';

// The tool and the last attempt of an action, as a feature's settler reads them, or null for an
// action that no row holds
export async function readSettledAttempt(
  db: Kysely<unknown>,
  actionID: string,
): Promise<SettledAttempt | null> {
  const row = await db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select(['task_id', 'tool', 'attempt_count'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  return row === undefined
    ? null
    : { actionID, taskID: row.task_id, tool: row.tool, attempt: row.attempt_count };
}
