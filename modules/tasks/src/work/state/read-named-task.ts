import type { ReadTx } from '@heynixie/kernel';
import { pickEventWords } from '../../state/pick-event-words.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { parseCreatedPayload } from './parse-created-payload.ts';

export interface NamedTask {
  readonly task: TaskItemRow;
  readonly brief: string;
}

// The task that has not ended and has exactly this name, or null.
export async function readNamedTask(
  tx: ReadTx<TasksScope>,
  name: string,
): Promise<NamedTask | null> {
  const open = await tx.db
    .selectFrom('tasks_tasks')
    .selectAll()
    .where('state', '=', 'open')
    .orderBy('created_at_ms')
    .execute();

  const payloads = await tx.readPayloads(open.map((task) => task.created_event_id));

  const named = open.flatMap((task) => {
    const words = pickEventWords(payloads.get(task.created_event_id), parseCreatedPayload);

    return words?.name === name ? [{ task, brief: words.brief }] : [];
  });

  return named[0] ?? null;
}
