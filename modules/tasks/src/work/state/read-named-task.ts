import type { ReadTx } from '@heynixie/kernel';
import { findEventText } from '../../state/find-event-text.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';

export interface NamedTask {
  readonly task: TaskItemRow;
  readonly brief: string | null;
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

  const task = open.find(
    (one) => findEventText(payloads.get(one.created_event_id), 'name') === name,
  );

  return task === undefined
    ? null
    : { task, brief: findEventText(payloads.get(task.created_event_id), 'brief') };
}
