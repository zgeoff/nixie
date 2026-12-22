import { agent } from '@heynixie/agent';
import type { ModelReply } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx, WriteTx } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { CONVERSATION_ID, DEFAULT_SLOTS, TASK_SUBJECT_TYPE } from '../constants.ts';
import { buildListQuestions } from '../operations/build-list-questions.ts';
import type { StartedTask } from '../operations/build-list-questions.ts';
import { buildReadLimits } from '../operations/build-read-limits.ts';
import { buildSetLimits } from '../operations/build-set-limits.ts';
import { tasksSettings } from '../settings/tasks-settings.ts';
import { readEventText } from '../state/read-event-text.ts';
import type { TasksScope, TasksTables } from '../types.ts';
import { PRICES_EVERY_MS, TASK_KINDS, THREAD_SUBJECT_TYPE } from './constants.ts';
import { readTaskGrant } from './grant/read-task-grant.ts';
import { TASK_MESSAGE_TYPES } from './messages/task-message-types.ts';
import { buildCreateTask } from './operations/build-create-task.ts';
import { buildEndTask } from './operations/build-end-task.ts';
import { buildForgetTask } from './operations/build-forget-task.ts';
import { buildListTasks } from './operations/build-list-tasks.ts';
import { buildMessageTask } from './operations/build-message-task.ts';
import { buildRaiseLimits } from './operations/build-raise-limits.ts';
import { buildSendTaskMessage } from './operations/build-send-task-message.ts';
import { buildStopTask } from './operations/build-stop-task.ts';
import { writePricesFound } from './runs/write-prices-found.ts';
import { writeRequestMetered } from './runs/write-request-metered.ts';
import { writeRunOpened } from './runs/write-run-opened.ts';
import { writeTurnEnded } from './runs/write-turn-ended.ts';
import { WORK_MIGRATIONS } from './schema/work-migrations.ts';
import { readTask } from './state/read-task.ts';
import { toTaskID } from './state/to-task-id.ts';
import { WORK_PROJECTION } from './state/work-projection.ts';
import { writeFired } from './triggers/write-fired.ts';
import { writeWaitBroken } from './triggers/write-wait-broken.ts';
import type { CreateTasksOptions, TaskContext, TaskParts, WorkFrame } from './types.ts';

// Background tasks, each on threads that a model runs. A one-off task opens a clean thread for each
// of its runs, and an ongoing one keeps its one thread. What starts a task is a trigger, which tasks
// never looks into.
export function createTasks(options: CreateTasksOptions) {
  const nested = options.taskTools.filter((tool) => tool.operation.startsWith('tasks.'));

  if (nested.length > 0) {
    throw new RangeError(
      `leave the tasks tools out of the tools a task may hold, so a task never creates or steers a task: ${nested.map((tool) => tool.name).join(', ')}`,
    );
  }

  const readSystem = async (tx: ReadTx<TasksScope>, threadID: string): Promise<string> => {
    const frame = await readFrame(tx, threadID);

    return options.renderSystem(tx.wired, frame);
  };

  const work = agent.modelThreads.use<TasksScope>({
    slots: options.slots ?? DEFAULT_SLOTS,
    renderSystem: readSystem,
    onWoken: async (tx, threadID) => {
      const task = await readTask(tx, toTaskID(threadID));

      invariant(task !== null, 'a thread of tasks belongs to a task');

      await writeRunOpened(tx, parts, task, threadID);
    },
    onReplied: async (tx, reply) => {
      await writeReplied(tx, reply);

      return [{ type: TASK_SUBJECT_TYPE, id: toTaskID(reply.threadID) }];
    },
    onTurnEnded: (tx, end) => writeTurnEnded(tx, parts, end),
    onRequestEnded: (tx, end) => writeRequestMetered(tx, options.priceAnswer, end),
  });

  const kit = defineFeature<TasksTables>()({
    name: 'tasks',
    subjects: {
      task: { shortIDPrefix: 'tsk' },
      run: { shortIDPrefix: 'trn' },
      settings: { shortIDPrefix: 'tse' },

      // Only the scope that today's jobs share names it.
      job: { shortIDPrefix: 'job' },
    },
    migrations: WORK_MIGRATIONS,
    uses: {
      work,
      messages: threads.messages.use(TASK_MESSAGE_TYPES),
      waits: threads.triggers.use<TasksScope>({
        onFired: (tx, fired) => writeFired(tx, parts, fired),
        onWaitBroken: (tx, broken) => writeWaitBroken(tx, parts, broken),
        mayStop: (_tx, _wait, by) => Promise.resolve(canStop(by)),
      }),
    },
  });

  const parts: TaskParts = {
    work,
    messages: kit.uses.messages,
    waits: kit.uses.waits,
    options,
  };

  const feature = kit.feature({
    operations: {
      'tasks.create': kit.operation(buildCreateTask(parts)),
      'tasks.end': kit.operation(buildEndTask()),
      'tasks.stop': kit.operation(buildStopTask(parts)),
      'tasks.list': kit.operation(buildListTasks(parts)),
      'tasks.message': kit.operation(buildMessageTask(parts)),
      'tasks.send': kit.operation(buildSendTaskMessage(parts)),
      'tasks.questions': kit.operation(
        buildListQuestions({
          family: options.family ?? {},
          threadType: THREAD_SUBJECT_TYPE,
          readStarted,
        }),
      ),
      'tasks.forget': kit.operation(buildForgetTask(parts)),
      'tasks.raise-limits': kit.operation(buildRaiseLimits(parts)),
      'tasks.limits': kit.operation(buildReadLimits()),
      'tasks.set-limits': kit.operation(buildSetLimits()),
    },
    projections: [kit.projection(WORK_PROJECTION), kit.projection(tasksSettings.projection)],
    workers: [
      kit.worker({
        name: 'prices',
        everyMs: PRICES_EVERY_MS,
        work: (context) => context.write((tx) => writePricesFound(tx, options.hasPrices)),
      }),
    ],
  });

  return {
    feature,

    // What rules for a task would cover, or null once it has ended.
    readTaskGrant: kit.readPort((tx, taskID: string) => readTaskGrant(tx, parts, taskID)),

    // The parts of nixie's own context that the task of a thread reads.
    readTaskContext: kit.readPort(async (tx, threadID: string): Promise<TaskContext> => {
      const frame = await readFrame(tx, threadID);

      return frame.context;
    }),
  };
}

async function readFrame(tx: ReadTx<TasksScope>, threadID: string): Promise<WorkFrame> {
  const taskID = toTaskID(threadID);

  const task = await readTask(tx, taskID);

  invariant(task !== null, 'a thread of tasks belongs to a task');

  const name = await readEventText(tx, task.created_event_id, 'name');
  const brief = await readEventText(tx, task.created_event_id, 'brief');

  return {
    name: name ?? taskID,
    brief: brief ?? '',
    isOngoing: task.is_ongoing === 1,
    context: { persona: task.has_persona === 1, memory: task.has_memory === 1 },
  };
}

// Keeps the last words of a turn, which the run's report gives.
async function writeReplied(tx: WriteTx<TasksScope>, reply: ModelReply): Promise<void> {
  if (!reply.isFinal || reply.run === null) {
    return;
  }

  await tx.append({
    kind: TASK_KINDS.replied,
    subject: { type: TASK_SUBJECT_TYPE, id: toTaskID(reply.threadID) },
    clear: { runID: reply.run.id },
    payload: { text: reply.text },
  });
}

// Whoever may stop a task may move its next time: the user and the conversation, and no task.
function canStop(by: ActionOrigin): boolean {
  const threadID = by.cause.findLast((one) => one.type === THREAD_SUBJECT_TYPE)?.id;

  return threadID === undefined || threadID === CONVERSATION_ID;
}

// The conversation starts every task, so no other thread started one.
async function readStarted(
  tx: ReadTx<TasksScope>,
  threadID: string,
): Promise<readonly StartedTask[]> {
  if (threadID !== CONVERSATION_ID) {
    return [];
  }

  const rows = await tx.db
    .selectFrom('tasks_tasks')
    .select(['task_id', 'created_event_id'])
    .orderBy('created_at_ms')
    .execute();

  return rows.map((row) => ({ taskID: row.task_id, eventID: row.created_event_id }));
}
