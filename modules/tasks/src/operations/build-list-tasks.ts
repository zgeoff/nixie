import { done, meaning } from '@heynixie/kernel';
import type { Operation, PayloadOpened } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TASKS } from '../constants.ts';
import { listTasksInput } from '../inputs/list-tasks-input.ts';
import { findEventText } from '../state/find-event-text.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import { toSubjectID } from '../to-subject-id.ts';
import type { TaskRow, TasksScope } from '../types.ts';

const taskView = z.object({
  taskID: meaning.id('tasks.task'),
  name: z.string().nullable(),
  state: z.enum(['running', 'idle', 'limited', 'done', 'failed', 'interrupted', 'stopped']),
  tools: z.array(z.string()),
  report: z.string().nullable(),
  createdAtMs: meaning.time(),
  endedAtMs: meaning.time().nullable(),
});

const listTasksOutput = z.object({ tasks: z.array(taskView) });

export function buildListTasks(): Operation<
  TasksScope,
  z.infer<typeof listTasksInput>,
  z.infer<typeof listTasksOutput>
> {
  return {
    description:
      'Lists tasks with their ID, name, state, tools and report. Use it before you start a task ' +
      'that may already run, or to read a report again. Set include to all for ended tasks too.',
    toolName: 'tasks_list',
    input: listTasksInput,
    output: listTasksOutput,
    impact: () => READS_TASKS,
    describe: (input) => ({
      sentence: input.include === 'all' ? 'List every task' : 'List running tasks',
      fields: [],
      approvingChangesNothing: true,
    }),
    apply: async (tx, input) => {
      const query = tx.db
        .selectFrom('tasks_items')
        .selectAll()
        .orderBy('created_at_ms')
        .orderBy('task_id');

      const rows = await (
        input.include === 'all' ? query : query.where('state', 'in', ['running', 'limited'])
      ).execute();

      const payloads = await tx.readPayloads([
        ...rows.map((row) => row.started_event_id),
        ...rows.flatMap((row) => (row.reply_event_id === null ? [] : [row.reply_event_id])),
      ]);

      return done({ tasks: rows.map((row) => buildTaskView(row, payloads)) });
    },
  };
}

function buildTaskView(
  row: TaskRow,
  payloads: ReadonlyMap<string, PayloadOpened>,
): z.infer<typeof taskView> {
  return {
    taskID: toSubjectID(row.task_id, 'tasks.task'),
    name: findEventText(payloads.get(row.started_event_id), 'name'),
    state: row.state,
    tools: [...parseToolsColumn(row.tools)],
    report:
      row.reply_event_id === null ? null : findEventText(payloads.get(row.reply_event_id), 'text'),
    createdAtMs: row.created_at_ms,
    endedAtMs: row.ended_at_ms,
  };
}
