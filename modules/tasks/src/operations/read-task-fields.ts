import type { DescriptionField, ReadTx } from '@heynixie/kernel';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { TasksScope } from '../types.ts';

// The task's name, for a question that names the task.
export async function readTaskFields(
  tx: ReadTx<TasksScope>,
  taskID: string,
): Promise<DescriptionField[]> {
  const row = await readTaskRow(tx, taskID);

  const name = row === null ? null : await readEventText(tx, row.started_event_id, 'name');

  return [{ label: 'Task', value: name ?? taskID }];
}
