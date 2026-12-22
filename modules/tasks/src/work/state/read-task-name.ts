import type { ReadTx } from '@heynixie/kernel';
import { readEventText } from '../../state/read-event-text.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';

// The task's name, or its ID once a forget or damage took the name.
export async function readTaskName(
  tx: ReadTx<TasksScope>,
  task: Pick<TaskItemRow, 'task_id' | 'created_event_id'>,
): Promise<string> {
  const name = await readEventText(tx, task.created_event_id, 'name');

  return name ?? task.task_id;
}
