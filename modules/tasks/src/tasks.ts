import type {
  Deliver,
  DeliveryItem,
  ReplyItem,
  RequestEnded,
  ResolveNoticeThread,
  ThreadInbox,
  ThreadPool,
  TurnEnded,
} from '@heynixie/agent';
import { createDeferred, defineFeature } from '@heynixie/kernel';
import type { Deferred, FeatureKit, WriteTx } from '@heynixie/kernel';
import { timer } from '@heynixie/timers';
import type { DueResult, DueTime } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { runTaskCleanup } from './cleanup/run-task-cleanup.ts';
import {
  DEFAULT_CLEANUP_EVERY_MS,
  DEFAULT_HOP_LIMIT,
  DEFAULT_SLOTS,
  LIMIT_HOLD,
  RUN_SUBJECT_TYPE,
  TASK_MESSAGE_OPERATION,
  ZONE_CHECK_EVERY_MS,
} from './constants.ts';
import { runJobDue } from './jobs/run-job-due.ts';
import { runZoneRearm } from './jobs/run-zone-rearm.ts';
import { buildForgetJob } from './operations/build-forget-job.ts';
import { buildForgetTask } from './operations/build-forget-task.ts';
import { buildListJobs } from './operations/build-list-jobs.ts';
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
import { parseModelColumn } from './state/parse-model-column.ts';
import { readTaskRow } from './state/read-task-row.ts';
import { tasksProjection } from './state/tasks-projection.ts';
import { buildLiveTurns } from './thread/build-live-turns.ts';
import { buildTaskThread } from './thread/build-task-thread.ts';
import type { ReadMark } from './thread/build-task-thread.ts';
import { buildTaskUses, readTurnRun } from './thread/build-task-uses.ts';
import { createTaskRuns } from './thread/create-task-runs.ts';
import { readNoticeThread } from './thread/read-notice-thread.ts';
import { readRunInbox } from './thread/read-run-inbox.ts';
import { readRunnableTasks } from './thread/read-runnable-tasks.ts';
import type { TurnRun } from './thread/types.ts';
import { writeDeliveredItem } from './thread/write-delivered-item.ts';
import { writeReply } from './thread/write-reply.ts';
import { writeRequestMeter } from './thread/write-request-meter.ts';
import { writeTaskEnd } from './thread/write-task-end.ts';
import type {
  MakeCapability,
  TaskChoices,
  TasksOptions,
  TasksScope,
  TasksTables,
  TranscriptEraser,
} from './types.ts';

// Background tasks, each a model loop thread whose capability reaches only the tools its start
// names. A started task reports its final reply and ends; a job's task reports each run and rests.
export function tasks(options: TasksOptions) {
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

  const turns = buildLiveTurns(options.ids);

  const availableOperations = new Set(options.taskTools.map((tool) => tool.operation));

  const running = options.isOnThreads === true ? buildTaskUses(options, turns) : null;
  const uses = running?.uses ?? null;

  const runs =
    uses === null
      ? null
      : createTaskRuns(uses.work, uses.threads, availableOperations, [TASK_MESSAGE_OPERATION]);

  const runtime: Deferred<TranscriptEraser> =
    uses === null
      ? (options.runtime ?? createDeferred<TranscriptEraser>())
      : { get: () => uses.work };

  // Each job's timers. The handler reads slotPorts only when a timer comes due, after start.
  const handleDue = (tx: WriteTx<TasksScope>, due: DueTime): Promise<DueResult> =>
    runJobDue(slotPorts, tx, due);

  const jobTimers = timer<TasksScope>(handleDue);

  const kit: FeatureKit<TasksScope> = defineFeature<TasksTables>()({
    name: 'tasks',
    subjects: {
      task: { shortIDPrefix: 't' },
      job: { shortIDPrefix: 'j' },
      run: { shortIDPrefix: 'k' },
      settings: {},
    },
    migrations: TASKS_MIGRATIONS,
    uses: { ...uses, due: jobTimers },
  });

  const deliver: Deliver = async (wired, item) => {
    if (uses === null) {
      invariant(options.deliver !== undefined, 'tasks that the loop polls need deliver');

      return options.deliver(wired, item);
    }

    invariant(options.homeThreadID !== undefined, 'tasks on threads need homeThreadID');

    const delivered = await uses.threads.deliver(wired, options.homeThreadID, 'reported', {
      key: item.key,
      value: { text: item.text },
      copies: [item.source],
      wake: true,
    });

    return delivered.kind === 'accepted'
      ? { kind: 'accepted', receipt: delivered.messageID }
      : { kind: 'wait', reason: `the thread ${options.homeThreadID} is not open` };
  };

  const readMarks = new Map<string, ReadMark>();

  const hopLimit = options.hopLimit ?? DEFAULT_HOP_LIMIT;

  const messagePorts = {
    runs,
    deliver,
    hopLimit,
    readLastOwnerMessageAtMs: options.readLastOwnerMessageAtMs,
  };

  const slotPorts = {
    runs,
    readZone: options.readZone,
    hasPrices: options.hasPrices,
    deliver,
    readLastOwnerMessageAtMs: options.readLastOwnerMessageAtMs,
    timers: jobTimers,
  };

  const startPorts = {
    runs,
    hopLimit,
    readLastOwnerMessageAtMs: options.readLastOwnerMessageAtMs,
    taskTools: options.taskTools,
    hasPrices: options.hasPrices,
  };

  const forgetPorts = { runtime, turns };

  const feature = kit.feature({
    operations: {
      'tasks.start': kit.operation(buildStartTask(startPorts)),
      'tasks.list': kit.operation(buildListTasks()),
      'tasks.stop': kit.operation(buildStopTask(slotPorts)),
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
      'tasks.raise-limits': kit.operation(buildRaiseLimits(runs)),
      'tasks.limits': kit.operation(buildReadLimits()),
      'tasks.set-limits': kit.operation(buildSetLimits()),
    },
    projections: [kit.projection(tasksProjection), kit.projection(tasksSettings.projection)],
    workers: [
      kit.worker({
        name: 'cleanup',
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

  if (running !== null) {
    running.connect({
      replied: async (tx, said) => {
        const run = await readTurnRun(tx, said.threadID, said.run);

        await writeReply(tx, run, {
          key: said.key,
          text: said.text,
          final: said.isFinal,
        });

        return [];
      },
      turnEnded: async (tx, end) => {
        const run = await readTurnRun(tx, end.threadID, end.run);

        await writeTaskEnd(tx, slotPorts, run, { turnID: end.turnID, outcome: end.outcome });

        tx.afterCommit(() => {
          turns.remove(run.taskID);
        });
      },
      requestEnded: async (tx, end) => {
        const run = await readTurnRun(tx, end.threadID, end.run);
        const verdict = await writeRequestMeter(tx, options.priceAnswer, run, end);
        const row = await readTaskRow(tx, run.taskID);

        // The run's questions and sends wait with it, until the user raises the limit.
        if (row?.state === 'limited') {
          await tx.hold({ type: RUN_SUBJECT_TYPE, id: run.runID }, LIMIT_HOLD);
        }

        return verdict;
      },
    });
  }

  const pool: ThreadPool = {
    name: 'tasks',
    slots: options.slots ?? DEFAULT_SLOTS,

    // A read port, so an idle poll writes nothing.
    list: kit.readPort(async (tx) => {
      const runnable = await readRunnableTasks(tx);

      const threadPorts = {
        system: options.system,
        availableOperations,
        makeCapability: readMakeCapability(options),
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

  // What the start of a thread's task chose. A thread whose task is gone has the usual of each.
  const readChoices = kit.readPort(async (tx, threadID: string): Promise<TaskChoices> => {
    const row = await readTaskRow(tx, threadID.slice('tasks/'.length));

    return { model: parseModelColumn(row?.model ?? null), memory: row?.memory ?? 'read' };
  });

  return { feature, pool, threadInbox, resolveNoticeThread, readChoices };
}

// A running system carries no job over.
function readNoCarriedJob(): null {
  return null;
}

function readMakeCapability(options: TasksOptions): MakeCapability {
  invariant(options.makeCapability !== undefined, 'a pool of tasks needs makeCapability');

  return options.makeCapability.get();
}
