import type { WriteTx } from '@heynixie/core';
import type { TaskRow } from '../types.ts';
import { parseTaskRow } from './parse-task-row.ts';

export function readTaskRow(tx: WriteTx, taskID: string): TaskRow | null {
  const row = tx.get('SELECT * FROM tasks_items WHERE task_id = ?', taskID);

  return row === undefined ? null : parseTaskRow(row);
}
