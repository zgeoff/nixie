import type { WriteTx } from '@heynixie/core';
import type { TaskRow } from '../types.ts';

// The hop a task's message carries one past: that of the newest message that woke its run, or the
// count that opened the run. So a fresh message from the owner's side starts the task's count again.
export function readTaskHop(tx: WriteTx, row: TaskRow): number {
  const found = tx.get(
    `SELECT hop FROM tasks_messages
      WHERE to_task = ? AND run_event_id = ? AND state = 'sent' AND kind = 'message' AND wakes = 1
      ORDER BY rowid DESC LIMIT 1`,
    row.task_id,
    row.run_event_id,
  )?.['hop'];

  return typeof found === 'number' ? found : row.hop;
}
