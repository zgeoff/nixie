import type { Kysely } from 'kysely';
import type { TasksTables } from '../../types';

// A task has an open wait while a question or request it sent has no reply, or a proposal it raised
// has no settlement.
export async function probeOpenWait(db: Kysely<unknown>, taskID: string): Promise<boolean> {
  const tasks = db.$extendTables<TasksTables>();

  const reply = await tasks
    .selectFrom('task_messages')
    .select('message_id')
    .where('from_task', '=', taskID)
    .where('wait_state', '=', 'open')
    .limit(1)
    .executeTakeFirst();

  if (reply !== undefined) {
    return true;
  }

  const proposal = await tasks
    .selectFrom('task_waits')
    .select('wait_id')
    .where('task_id', '=', taskID)
    .where('wait_state', '=', 'open')
    .limit(1)
    .executeTakeFirst();

  return proposal !== undefined;
}
