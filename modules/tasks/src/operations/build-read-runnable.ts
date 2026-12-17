import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseTaskRow } from '../state/parse-task-row.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import { readEventText } from '../state/read-event-text.ts';
import type { RunnableTask } from '../types.ts';

type NoInput = Readonly<Record<string, never>>;

// Oldest first, so the model loop's slots take tasks in the order they started.
export function buildReadRunnable(): Operation<NoInput, readonly RunnableTask[]> {
  return operation<NoInput, readonly RunnableTask[]>({
    parse: () => ({ kind: 'valid', input: {} }),
    run: (tx) =>
      tx
        .all("SELECT * FROM tasks_items WHERE state = 'running' ORDER BY created_at_ms, task_id")
        .map((found) => {
          const row = parseTaskRow(found);

          const task = {
            taskID: row.task_id,
            name: readEventText(tx, row.started_event_id, 'name') ?? row.task_id,
            brief: readEventText(tx, row.started_event_id, 'brief') ?? '',
            tools: parseToolsColumn(row.tools),
            runEventID: row.run_event_id,
          };

          return row.job_id === null ? task : Object.assign(task, { jobID: row.job_id });
        }),
  });
}
