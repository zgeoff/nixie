import { runTaskCleanup } from './cleanup/run-task-cleanup.ts';
import { DEFAULT_CLEANUP_EVERY_MS, DEFAULT_SLOTS } from './constants.ts';
import { buildForgetTask } from './operations/build-forget-task.ts';
import { buildListTasks } from './operations/build-list-tasks.ts';
import { buildReadInbox } from './operations/build-read-inbox.ts';
import { buildReadRunnable } from './operations/build-read-runnable.ts';
import { buildStartTask } from './operations/build-start-task.ts';
import { buildStopTask } from './operations/build-stop-task.ts';
import { tasksProjection } from './state/tasks-projection.ts';
import { TASKS_SCHEMA } from './state/tasks-schema.ts';
import { buildTaskThread } from './thread/build-task-thread.ts';
import type { RunnableTask, Tasks, TasksOptions } from './types.ts';

// Background tasks the assistant starts. Each runs as its own model loop thread in the pool, with
// only the tools its start names, and ends with its first turn: the final reply goes to the main
// thread as its report.
export function tasks(options: TasksOptions): Tasks {
  const nested = options.tools.filter((tool) => tool.operation.startsWith('tasks.'));

  if (nested.length > 0) {
    throw new RangeError(
      `leave the tasks tools out of the tools a task may hold, so a task never starts or steers a task: ${nested.map((tool) => tool.name).join(', ')}`,
    );
  }

  const ports = {
    dispatchFor: options.dispatchFor,
    deliver: options.deliver,
    tools: options.tools,
  };

  const readRunnable = options.dispatchFor(['tasks.runnable']);

  return {
    name: 'tasks',
    schema: TASKS_SCHEMA,
    projections: [tasksProjection],
    operations: {
      'tasks.start': buildStartTask(options.tools),
      'tasks.list': buildListTasks(),
      'tasks.stop': buildStopTask(),
      'tasks.forget': buildForgetTask(options.eraseTranscript),
      'tasks.runnable': buildReadRunnable(),
      'tasks.inbox': buildReadInbox(),
    },
    pool: {
      name: 'tasks',
      slots: options.slots ?? DEFAULT_SLOTS,
      list: async () => {
        const result = await readRunnable('tasks.runnable', {});

        return result.kind === 'done'
          ? parseRunnable(result.value).map((task) => buildTaskThread(ports, task))
          : [];
      },
    },
    workers: [
      {
        name: 'cleanup',
        everyMs: options.cleanupEveryMs ?? DEFAULT_CLEANUP_EVERY_MS,
        run: (ctx) =>
          Promise.try(() => {
            runTaskCleanup(ctx, options.eraseTranscript);
          }),
      },
    ],
  };
}

function parseRunnable(value: unknown): RunnableTask[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((task: unknown): RunnableTask[] =>
    typeof task === 'object' &&
    task !== null &&
    'taskID' in task &&
    typeof task.taskID === 'string' &&
    'tools' in task &&
    Array.isArray(task.tools)
      ? [{ taskID: task.taskID, tools: task.tools.filter((tool) => typeof tool === 'string') }]
      : [],
  );
}
