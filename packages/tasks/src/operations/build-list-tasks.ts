import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { parseListTasksInput } from '../inputs/parse-list-tasks-input.ts';
import { parseTaskRow } from '../state/parse-task-row.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import { readEventText } from '../state/read-event-text.ts';
import type { ListTasksInput, TaskRow, TaskView } from '../types.ts';

export function buildListTasks(): Operation<ListTasksInput, readonly TaskView[]> {
  return operation<ListTasksInput, readonly TaskView[]>({
    parse: parseListTasksInput,
    run(tx, input) {
      const rows =
        input.include === 'all'
          ? tx.all('SELECT * FROM tasks_items ORDER BY created_at_ms, task_id')
          : tx.all(
              "SELECT * FROM tasks_items WHERE state = 'running' ORDER BY created_at_ms, task_id",
            );

      return rows.map((row) => readTaskView(tx, parseTaskRow(row)));
    },
  });
}

function readTaskView(tx: WriteTx, row: TaskRow): TaskView {
  return {
    taskID: row.task_id,
    name: readEventText(tx, row.started_event_id, 'name'),
    state: row.state,
    tools: parseToolsColumn(row.tools),
    report: row.reply_event_id === null ? null : readEventText(tx, row.reply_event_id, 'text'),
    createdAtMs: row.created_at_ms,
    endedAtMs: row.ended_at_ms,
  };
}
