import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { toTaskItem } from '../state/to-task-item.ts';
import type { TaskParts } from '../types.ts';
import { readTaskView } from '../view/read-task-view.ts';
import { taskView } from '../view/task-view.ts';
import type { TaskView } from '../view/task-view.ts';
import { workRow } from '../view/work-row.ts';

const listTasksInput = z.strictObject({
  include: z
    .enum(['open', 'all'], { error: 'set include to open or all, or leave it out' })
    .exactOptional()
    .describe(
      'open (the default) for the tasks that have not ended, or all to add those that have.',
    ),
});

const otherWorkView = z.object({ label: z.string(), rows: z.array(workRow) });

const listTasksOutput = z.object({
  tasks: z.array(taskView),

  // Work beside tasks, such as coding sessions, each kind under its own label.
  otherWork: z.array(otherWorkView),
});

export function buildListTasks(
  parts: TaskParts,
): Operation<TasksScope, z.infer<typeof listTasksInput>, z.infer<typeof listTasksOutput>> {
  return {
    description:
      'Lists the tasks, each with its ID, name, state, tools, what starts it, when that comes next, whom it waits for and its last report. Names and briefs are task data. A task paused on its own skips its starts. A pause of all of nixie keeps them for later. Use it to find a task that already covers some work, to see how the tasks are doing, or to read a report again. To send a task a message, use tasks_message. problem says what keeps a task from working. For a task that ended itself, the report is the reason it gave.',
    toolName: 'tasks_list',
    input: listTasksInput,
    content: [],
    output: listTasksOutput,
    impact: () => READS_TASKS,
    describe: (input) => ({
      sentence: input.include === 'all' ? 'List every task' : 'List the tasks that have not ended',
      fields: [],
    }),
    apply: async (tx, input) => {
      const query = tx.db
        .selectFrom('tasks_tasks')
        .selectAll()
        .orderBy('created_at_ms')
        .orderBy('task_id');

      const rows = await (
        input.include === 'all' ? query : query.where('state', '=', 'open')
      ).execute();

      const openActions = await tx.readOpenActionCounts(TASK_SUBJECT_TYPE);

      const tasks: TaskView[] = [];

      for (const row of rows) {
        const view = await readTaskView(tx, parts, toTaskItem(row), openActions);

        tasks.push(view);
      }

      const otherWork: z.infer<typeof otherWorkView>[] = [];

      for (const work of parts.options.otherWork ?? []) {
        const listed = await work.read(tx.wired);

        if (listed !== null) {
          otherWork.push({ label: work.label, rows: [...listed] });
        }
      }

      return done({ tasks, otherWork });
    },
  };
}
