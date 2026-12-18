import type { ReadTx } from '@heynixie/kernel';
import { findEventText } from '../state/find-event-text.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import type { TasksScope } from '../types.ts';

export interface RunnableTask {
  readonly taskID: string;
  readonly name: string;
  readonly brief: string;
  readonly reach: readonly string[];
  readonly runEventID: string;
  readonly runID: string;
  readonly jobID: string | null;
}

// The tasks whose run the model loop may take a turn for, oldest first, so its slots take tasks in
// the order they started. A run held at a limit is left out until the owner raises it.
export async function readRunnableTasks(tx: ReadTx<TasksScope>): Promise<RunnableTask[]> {
  const rows = await tx.db
    .selectFrom('tasks_items')
    .selectAll()
    .where('state', '=', 'running')
    .where('run_id', 'is not', null)
    .orderBy('created_at_ms')
    .orderBy('task_id')
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.started_event_id));

  return rows.map((row) => {
    const started = payloads.get(row.started_event_id);

    return {
      taskID: row.task_id,
      name: findEventText(started, 'name') ?? row.task_id,
      brief: findEventText(started, 'brief') ?? '',
      reach: [...parseToolsColumn(row.reach)],
      runEventID: row.run_event_id,
      runID: row.run_id ?? '',
      jobID: row.job_id,
    };
  });
}
