import type {
  DeliveryItem,
  ReplyItem,
  RequestEnded,
  ResolveNoticeThread,
  ThreadInbox,
  ThreadPool,
  TurnEnded,
} from '@heynixie/agent';
import { AGENT_THREAD_TYPE } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { timers } from '@heynixie/timers';
import type { DueResult, DueTime } from '@heynixie/timers';
import { runTaskCleanup } from './cleanup/run-task-cleanup.ts';
import {
  DEFAULT_CLEANUP_EVERY_MS,
  DEFAULT_HOP_LIMIT,
  DEFAULT_SLOTS,
  RUN_SUBJECT_TYPE,
  TASK_SUBJECT_TYPE,
  ZONE_CHECK_EVERY_MS,
} from './constants.ts';
import { runJobDue } from './jobs/run-job-due.ts';
import { runZoneRearm } from './jobs/run-zone-rearm.ts';
import { buildForgetJob } from './operations/build-forget-job.ts';
import { buildForgetTask } from './operations/build-forget-task.ts';
import { buildListJobs } from './operations/build-list-jobs.ts';
import { buildListQuestions } from './operations/build-list-questions.ts';
import type { StartedTask } from './operations/build-list-questions.ts';
import { buildListTasks } from './operations/build-list-tasks.ts';
import { buildMessageTask } from './operations/build-message-task.ts';
import { buildRaiseLimits } from './operations/build-raise-limits.ts';
import { buildReadLimits } from './operations/build-read-limits.ts';
import { buildScheduleTask } from './operations/build-schedule-task.ts';
import { buildSendTaskMessage } from './operations/build-send-task-message.ts';
import { buildSetLimits } from './operations/build-set-limits.ts';
import { buildStartTask } from './operations/build-start-task.ts';
import { buildStopTask } from './operations/build-stop-task.ts';
import { buildUnscheduleJob } from './operations/build-unschedule-job.ts';
import { TASKS_MIGRATIONS } from './schema/tasks-migrations.ts';
import { tasksSettings } from './settings/tasks-settings.ts';
import { tasksProjection } from './state/tasks-projection.ts';
import { buildLiveTurns } from './thread/build-live-turns.ts';
import { buildTaskThread } from './thread/build-task-thread.ts';
import type { ReadMark } from './thread/build-task-thread.ts';
import { readNoticeThread } from './thread/read-notice-thread.ts';
import { readRunInbox } from './thread/read-run-inbox.ts';
import { readRunnableTasks } from './thread/read-runnable-tasks.ts';
import type { TurnRun } from './thread/types.ts';
import { writeDeliveredItem } from './thread/write-delivered-item.ts';
import { writeReply } from './thread/write-reply.ts';
import { writeRequestMeter } from './thread/write-request-meter.ts';
import { writeTaskEnd } from './thread/write-task-end.ts';
import type { TasksOptions, TasksScope, TasksTables } from './types.ts';

// Background tasks, each a model loop thread whose capability reaches only the tools its start
// names. A started task reports its final reply and ends; a job's task reports each run and rests.
export function createPolledTasks(options: TasksOptions) {
  const grantableTools = options.grantableTools ?? options.taskTools;

  const ungrantable = options.taskTools.filter(
    (tool) => !grantableTools.some((grantable) => grantable.name === tool.name),
  );

  if (ungrantable.length > 0) {
    throw new RangeError(
      `list every task tool among the grantable tools too, so a job may be granted it: ${ungrantable.map((tool) => tool.name).join(', ')}`,
    );
  }

  const nested = [...options.taskTools, ...grantableTools].filter((tool) =>
    tool.operation.startsWith('tasks.'),
  );

  if (nested.length > 0) {
    throw new RangeError(
      `leave the tasks tools out of the tools a task may hold, so a task never starts or steers a task: ${nested.map((tool) => tool.name).join(', ')}`,
    );
  }

  // Each job's timers. The handler reads slotPorts only when a timer comes due, after start.
  const handleDue = (tx: WriteTx<TasksScope>, due: DueTime): Promise<DueResult> =>
    runJobDue(slotPorts, tx, due);

  const kit = defineFeature<TasksTables>()({
    name: 'tasks',
    subjects: {
      task: { shortIDPrefix: 'tsk' },
      job: { shortIDPrefix: 'job' },
      run: { shortIDPrefix: 'trn' },
      settings: { shortIDPrefix: 'tse' },
    },
    migrations: TASKS_MIGRATIONS,
    uses: { due: timers.use<TasksScope>({ onDue: handleDue }) },
  });

  const jobTimers = kit.uses.due;
  const turns = buildLiveTurns(options.ids);

  const readMarks = new Map<string, ReadMark>();

  const hopLimit = options.hopLimit ?? DEFAULT_HOP_LIMIT;

  const messagePorts = {
    deliver: options.deliver,
    hopLimit,
    readLastOwnerMessageAtMs: options.readLastOwnerMessageAtMs,
  };

  const slotPorts = {
    readZone: options.readZone,
    hasPrices: options.hasPrices,
    deliver: options.deliver,
    readLastOwnerMessageAtMs: options.readLastOwnerMessageAtMs,
    timers: jobTimers,
  };

  const startPorts = {
    hopLimit,
    readLastOwnerMessageAtMs: options.readLastOwnerMessageAtMs,
    taskTools: options.taskTools,
    hasPrices: options.hasPrices,
  };

  const forgetPorts = { runtime: options.runtime, turns };

  const feature = kit.feature({
    operations: {
      'tasks.start': kit.operation(buildStartTask(startPorts)),
      'tasks.list': kit.operation(buildListTasks()),
      'tasks.questions': kit.operation(
        buildListQuestions({
          family: options.family ?? {},
          threadType: AGENT_THREAD_TYPE,
          readStarted: readStartedRows,
        }),
      ),
      'tasks.stop': kit.operation(buildStopTask()),
      'tasks.forget': kit.operation(buildForgetTask(forgetPorts)),
      'tasks.schedule': kit.operation(
        buildScheduleTask({
          ...startPorts,
          timers: jobTimers,
          readZone: options.readZone,
          readCarriedJob: options.readCarriedJob ?? readNoCarriedJob,
          grantableTools,
        }),
      ),
      'tasks.jobs': kit.operation(buildListJobs()),
      'tasks.unschedule': kit.operation(buildUnscheduleJob(jobTimers)),
      'tasks.forget-job': kit.operation(buildForgetJob({ ...forgetPorts, timers: jobTimers })),
      'tasks.message': kit.operation(buildMessageTask(messagePorts)),
      'tasks.send': kit.operation(buildSendTaskMessage(messagePorts)),
      'tasks.raise-limits': kit.operation(buildRaiseLimits()),
      'tasks.limits': kit.operation(buildReadLimits()),
      'tasks.set-limits': kit.operation(buildSetLimits()),
    },
    projections: [kit.projection(tasksProjection), kit.projection(tasksSettings.projection)],
    workers: [
      kit.worker({
        name: 'cleanup',
        runsWhileHeld: true,
        everyMs: options.cleanupEveryMs ?? DEFAULT_CLEANUP_EVERY_MS,
        work: (context) => runTaskCleanup(context, forgetPorts),
      }),
      kit.worker({
        name: 'zone-rearm',
        everyMs: ZONE_CHECK_EVERY_MS,
        work: (context) => runZoneRearm(context, { timers: jobTimers, readZone: options.readZone }),
      }),
    ],
  });

  const reply = kit.port((tx, run: TurnRun, item: ReplyItem) => writeReply(tx, run, item));

  const endTurn = kit.port(async (tx, run: TurnRun, end: TurnEnded) => {
    await writeTaskEnd(tx, slotPorts, run, end);

    tx.afterCommit(() => {
      turns.remove(run.taskID);
    });
  });

  const meter = kit.port((tx, run: TurnRun, end: RequestEnded) =>
    writeRequestMeter(tx, options.priceAnswer, run, end),
  );

  const readInbox = kit.readPort(
    (tx, taskID: string, afterMessageID: string | null, limit: number) =>
      readRunInbox(tx, taskID, afterMessageID, limit),
  );

  const availableOperations = new Set(options.taskTools.map((tool) => tool.operation));

  const pool: ThreadPool = {
    name: 'tasks',
    slots: options.slots ?? DEFAULT_SLOTS,
    wakesOn: { subjectTypes: [TASK_SUBJECT_TYPE, RUN_SUBJECT_TYPE] },

    // A read port, so an idle poll writes nothing.
    list: kit.readPort(async (tx) => {
      const runnable = await readRunnableTasks(tx);

      const threadPorts = {
        system: options.system,
        availableOperations,
        makeCapability: options.makeCapability.get(),
        renderOutsideText: options.renderOutsideText,
        readInbox,
        reply,
        endTurn,
        meter,
        turns,
        readMarks,
      };

      const listedIDs = new Set(runnable.map((task) => task.taskID));

      for (const taskID of readMarks.keys()) {
        if (!listedIDs.has(taskID)) {
          readMarks.delete(taskID);
        }
      }

      // Listed, so the loop may start a turn of it before the next list.
      for (const task of runnable) {
        turns.add(task.taskID);
      }

      return runnable.map((task) => buildTaskThread(threadPorts, task));
    }),
  };

  const deliverItem = kit.port((tx, sender: string, threadID: string, item: DeliveryItem) =>
    writeDeliveredItem(tx, { sender, taskID: threadID.slice('tasks/'.length), item }),
  );

  // The inbox of every task's thread, for items the sender named delivers.
  const threadInbox = (sender: string): ThreadInbox => ({
    owns: (threadID) => threadID.startsWith('tasks/'),
    deliver: (tx, threadID, item) => deliverItem(tx, sender, threadID, item),
  });

  const resolveNoticeThread: ResolveNoticeThread = kit.readPort((tx, notice) =>
    readNoticeThread(tx, notice),
  );

  return { feature, pool, threadInbox, resolveNoticeThread };
}

async function readStartedRows(
  tx: ReadTx<TasksScope>,
  threadID: string,
): Promise<readonly StartedTask[]> {
  const rows = await tx.db
    .selectFrom('tasks_items')
    .select(['task_id', 'started_event_id'])
    .where('starter_thread', '=', threadID)
    .orderBy('created_at_ms')
    .execute();

  return rows.map((row) => ({ taskID: row.task_id, eventID: row.started_event_id }));
}

// A running system carries no job over.
function readNoCarriedJob(): null {
  return null;
}
