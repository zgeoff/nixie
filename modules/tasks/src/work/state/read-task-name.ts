import type { ReadTx } from '@heynixie/kernel';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { parseCreatedPayload } from './parse-created-payload.ts';

// The task's name, or its ID once a forget or damage took the name.
export async function readTaskName(
  tx: ReadTx<TasksScope>,
  task: Pick<TaskItemRow, 'task_id' | 'created_event_id'>,
): Promise<string> {
  const words = await readEventWords(tx, task.created_event_id, parseCreatedPayload);

  return words?.name ?? task.task_id;
}
