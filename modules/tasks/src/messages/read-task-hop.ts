import type { ReadTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { TaskRow, TasksScope } from '../types.ts';

// The hop a task's message carries one past: that of the newest message that woke its run, or the
// count that opened the run. So a fresh message from the owner's side starts the task's count again.
export async function readTaskHop(tx: ReadTx<TasksScope>, row: TaskRow): Promise<number> {
  const found = await tx.db
    .selectFrom('tasks_messages')
    .select('hop')
    .where('to_task', '=', row.task_id)
    .where('run_event_id', '=', row.run_event_id)
    .where('state', '=', 'sent')
    .where('kind', '=', 'message')
    .where('wakes', '=', 1)
    .where('sender', 'is', null)
    .orderBy(sql`rowid`, 'desc')
    .limit(1)
    .executeTakeFirst();

  return found?.hop ?? row.hop;
}
