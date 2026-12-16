import type { Worker } from '@heynixie/core';
import { runTaskCleanup } from './cleanup/run-task-cleanup.ts';
import { runIdleClock } from './clock/run-idle-clock.ts';
import {
  DEFAULT_CLEANUP_EVERY_MS,
  DEFAULT_HOP_LIMIT,
  DEFAULT_SLOTS,
  IDLE_CLOCK_EVERY_MS,
} from './constants.ts';
import { runJobDue } from './jobs/run-job-due.ts';
import { buildForgetJob } from './operations/build-forget-job.ts';
import { buildForgetTask } from './operations/build-forget-task.ts';
import { buildListJobs } from './operations/build-list-jobs.ts';
import { buildListTasks } from './operations/build-list-tasks.ts';
import { buildMessageTask } from './operations/build-message-task.ts';
import { buildReadInbox } from './operations/build-read-inbox.ts';
import { buildReadRunnable } from './operations/build-read-runnable.ts';
import { buildScheduleTask } from './operations/build-schedule-task.ts';
import { buildSendTaskMessage } from './operations/build-send-task-message.ts';
import { buildStartTask } from './operations/build-start-task.ts';
import { buildStopTask } from './operations/build-stop-task.ts';
import { buildUnscheduleJob } from './operations/build-unschedule-job.ts';
import { tasksProjection } from './state/tasks-projection.ts';
import { TASKS_SCHEMA } from './state/tasks-schema.ts';
import { buildLiveTurns } from './thread/build-live-turns.ts';
import { buildTaskThread } from './thread/build-task-thread.ts';
import type { RunnableTask, Tasks, TasksOptions } from './types.ts';
import { isTimeZone } from './zone/is-time-zone.ts';

// Background tasks, each a model loop thread with only the tools its start names. A started task
// ends with its first turn and reports its final reply to the main thread. A job's task reports
// each run, and rests between runs with its thread kept.
export function tasks(options: TasksOptions): Tasks {
  const nested = options.tools.filter((tool) => tool.operation.startsWith('tasks.'));

  if (nested.length > 0) {
    throw new RangeError(
      `leave the tasks tools out of the tools a task may hold, so a task never starts or steers a task: ${nested.map((tool) => tool.name).join(', ')}`,
    );
  }

  if (!isTimeZone(options.ownerZone)) {
    throw new RangeError(
      `set ownerZone to an IANA zone, such as Australia/Sydney: ${options.ownerZone}`,
    );
  }

  if (
    options.idleClock !== undefined &&
    !(Number.isFinite(options.idleClock.wakeAfterMs) && options.idleClock.wakeAfterMs > 0)
  ) {
    throw new RangeError(
      `set idleClock.wakeAfterMs to a wait longer than zero, in milliseconds: ${options.idleClock.wakeAfterMs}`,
    );
  }

  const turns = buildLiveTurns();

  const ports = {
    system: options.system,
    dispatchFor: options.dispatchFor,
    deliver: options.deliver,
    tools: options.tools,
    turns,
  };

  const messagePorts = {
    deliver: options.deliver,
    hopLimit: options.hopLimit ?? DEFAULT_HOP_LIMIT,
    readLastOwnerMessageAtMs: options.readLastOwnerMessageAtMs,
  };

  const forgetPorts = { eraseTranscript: options.eraseTranscript, turns };
  const readRunnable = options.dispatchFor(['tasks.runnable']);

  return {
    name: 'tasks',
    schema: TASKS_SCHEMA,
    projections: [tasksProjection],
    operations: {
      'tasks.start': buildStartTask(options.tools, messagePorts),
      'tasks.list': buildListTasks(),
      'tasks.stop': buildStopTask(),
      'tasks.forget': buildForgetTask(forgetPorts),
      'tasks.schedule': buildScheduleTask(options),
      'tasks.jobs': buildListJobs(),
      'tasks.unschedule': buildUnscheduleJob(options.timers),
      'tasks.forget-job': buildForgetJob({ ...forgetPorts, timers: options.timers }),
      'tasks.message': buildMessageTask(messagePorts),
      'tasks.send': buildSendTaskMessage(messagePorts),
      'tasks.runnable': buildReadRunnable(),
      'tasks.inbox': buildReadInbox(),
    },
    pool: {
      name: 'tasks',
      slots: options.slots ?? DEFAULT_SLOTS,
      list: async () => {
        const result = await readRunnable('tasks.runnable', {});

        if (result.kind !== 'done') {
          return [];
        }

        const runnable = parseRunnable(result.value);

        // Listed, so the loop may start a turn of it before the next list.
        for (const task of runnable) {
          turns.add(task.taskID);
        }

        return runnable.map((task) => buildTaskThread(ports, task));
      },
    },
    onDue: (tx, due) => runJobDue(options, tx, due),
    workers: [
      {
        name: 'cleanup',
        everyMs: options.cleanupEveryMs ?? DEFAULT_CLEANUP_EVERY_MS,
        run: (ctx) =>
          Promise.try(() => {
            runTaskCleanup(ctx, forgetPorts);
          }),
      },
      ...buildClockWorkers(options),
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
    'name' in task &&
    typeof task.name === 'string' &&
    'brief' in task &&
    typeof task.brief === 'string' &&
    'runEventID' in task &&
    typeof task.runEventID === 'string' &&
    'tools' in task &&
    Array.isArray(task.tools)
      ? [
          {
            taskID: task.taskID,
            name: task.name,
            brief: task.brief,
            runEventID: task.runEventID,
            tools: task.tools.filter((tool) => typeof tool === 'string'),
            ...('jobID' in task && typeof task.jobID === 'string' ? { jobID: task.jobID } : {}),
          },
        ]
      : [],
  );
}

function buildClockWorkers(options: TasksOptions): Worker[] {
  const clock = options.idleClock;

  if (clock === undefined) {
    return [];
  }

  return [
    {
      name: 'idle-clock',
      everyMs: IDLE_CLOCK_EVERY_MS,
      run: (ctx) =>
        Promise.try(() => {
          runIdleClock(ctx, clock, options.ownerZone);
        }),
    },
  ];
}
