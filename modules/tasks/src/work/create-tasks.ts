import { agent } from '@heynixie/agent';
import type { ModelReply } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx, SubjectRef, WriteTx } from '@heynixie/kernel';
import { findAskingThread, threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { DEFAULT_SLOTS, RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { buildListQuestions } from '../operations/build-list-questions.ts';
import type { StartedTask } from '../operations/build-list-questions.ts';
import { buildReadWakeLimit } from '../operations/build-read-wake-limit.ts';
import { buildSetWakeLimit } from '../operations/build-set-wake-limit.ts';
import { readWakeLimit } from '../settings/read-wake-limit.ts';
import { tasksSettings } from '../settings/tasks-settings.ts';
import { readEventWords } from '../state/read-event-words.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { TasksScope, TasksTables } from '../types.ts';
import { createTaskRecovery } from './cleanup/create-task-recovery.ts';
import { runTranscriptCleanup } from './cleanup/run-transcript-cleanup.ts';
import { CLEANUP_EVERY_MS, MODELS_EVERY_MS, SPENT_RUNS_EVERY_MS, TASK_KINDS } from './constants.ts';
import { readTaskGrant } from './grant/read-task-grant.ts';
import { TASK_MESSAGE_TYPES } from './messages/task-message-types.ts';
import { buildChangeTask } from './operations/build-change-task.ts';
import { buildCreateTask } from './operations/build-create-task.ts';
import { buildEndTask } from './operations/build-end-task.ts';
import { buildForgetTask } from './operations/build-forget-task.ts';
import { buildListNotices } from './operations/build-list-notices.ts';
import { buildListRuns } from './operations/build-list-runs.ts';
import { buildListTasks } from './operations/build-list-tasks.ts';
import { buildMessageTask } from './operations/build-message-task.ts';
import { buildPostToTask } from './operations/build-post-to-task.ts';
import { buildReadTask } from './operations/build-read-task.ts';
import { buildSendTaskMessage } from './operations/build-send-task-message.ts';
import { buildStopTask } from './operations/build-stop-task.ts';
import { buildUndoChange } from './operations/build-undo-change.ts';
import { runSpentRuns } from './runs/run-spent-runs.ts';
import { writeModelsTaken } from './runs/write-models-taken.ts';
import { writeRequestMetered } from './runs/write-request-metered.ts';
import { writeRunOpened } from './runs/write-run-opened.ts';
import { writeTurnEnded } from './runs/write-turn-ended.ts';
import { WORK_MIGRATIONS } from './schema/work-migrations.ts';
import { parseDefinitionWords } from './state/parse-definition-words.ts';
import { pickTaskThreadID } from './state/pick-task-thread-id.ts';
import { readTaskName } from './state/read-task-name.ts';
import { readTask } from './state/read-task.ts';
import { readThreadTask } from './state/read-thread-task.ts';
import { toTaskID } from './state/to-task-id.ts';
import { WORK_PROJECTION } from './state/work-projection.ts';
import { writeFired } from './triggers/write-fired.ts';
import { writeWaitBroken } from './triggers/write-wait-broken.ts';
import type { CreateTasksOptions, TaskContext, TaskParts, WorkFrame } from './types.ts';

// Background tasks, each on threads that a model runs. A one-off task opens a clean thread for each
// of its runs, and an ongoing one keeps its one thread. What starts a task is a trigger, which tasks
// never looks into.
export function createTasks(options: CreateTasksOptions) {
  const readSystem = async (tx: ReadTx<TasksScope>, threadID: string): Promise<string> => {
    const frame = await readFrame(tx, threadID);

    return options.renderSystem(tx.wired, frame);
  };

  const renderCompaction = options.renderCompaction;

  const work = agent.modelThreads.use<TasksScope>({
    slots: options.slots ?? DEFAULT_SLOTS,
    renderSystem: readSystem,
    ...(renderCompaction === undefined
      ? {}
      : {
          renderCompaction: (tx, threadID, summary) =>
            renderCompaction(tx.wired, threadID, summary),
        }),
    onWoken: async (tx, threadID) => {
      const task = await readTask(tx, toTaskID(threadID));

      invariant(task !== null, 'a thread of tasks belongs to a task');

      await writeRunOpened(tx, parts, task, { threadID, startedBy: null });
    },
    onReplied: writeReplied,
    onTurnEnded: (tx, end) => writeTurnEnded(tx, parts, end),
    onRequestEnded: (tx, end) => writeRequestMetered(tx, options.findPrice, end),
  });

  const kit = defineFeature<TasksTables>()({
    name: 'tasks',
    subjects: {
      task: { shortIDPrefix: 'tsk', forget: 'never' },
      run: { shortIDPrefix: 'trn', forget: 'never' },
      settings: { shortIDPrefix: 'tse', forget: 'plain' },
    },
    migrations: WORK_MIGRATIONS,
    uses: {
      work,
      messages: threads.messages.use(TASK_MESSAGE_TYPES),
      waits: threads.triggers.use<TasksScope>({
        onFired: (tx, fired) => writeFired(tx, parts, fired),
        onWaitBroken: (tx, broken) => writeWaitBroken(tx, parts, broken),
        mayStop: (_tx, _wait, by) => Promise.resolve(canStop(options.threadID, by)),
      }),
    },
  });

  const parts: TaskParts = {
    work,
    messages: kit.uses.messages,
    waits: kit.uses.waits,
    options,
  };

  const recovery = createTaskRecovery(parts);

  const feature = kit.feature({
    about: 'work that runs on its own as a task, and the messages to and from a task.',
    operations: {
      'tasks.create': kit.operation(buildCreateTask(parts)),
      'tasks.change': kit.operation(buildChangeTask(parts)),
      'tasks.end': kit.operation(buildEndTask()),
      'tasks.stop': kit.operation(buildStopTask(parts)),
      'tasks.list': kit.operation(buildListTasks(parts)),
      'tasks.read': kit.operation(buildReadTask(parts)),
      'tasks.runs': kit.operation(buildListRuns(parts)),
      'tasks.notices': kit.operation(buildListNotices(parts)),
      'tasks.undo': kit.operation(buildUndoChange(parts)),
      'tasks.message': kit.operation(buildMessageTask(parts)),
      'tasks.post': kit.operation(buildPostToTask(parts)),
      'tasks.send': kit.operation(buildSendTaskMessage(parts)),
      'tasks.questions': kit.operation(
        buildListQuestions({
          toToolName: options.toToolName,
          readStarted: (tx, threadID) => readStarted(tx, options.threadID, threadID),
        }),
      ),
      'tasks.forget': kit.operation(buildForgetTask(parts)),
      'tasks.read-wake-limit': kit.operation(buildReadWakeLimit()),
      'tasks.set-wake-limit': kit.operation(buildSetWakeLimit()),
    },
    projections: [kit.projection(WORK_PROJECTION), kit.projection(tasksSettings.projection)],
    inMemory: [recovery.projection],
    workers: [
      kit.worker({
        name: 'cleanup',
        everyMs: CLEANUP_EVERY_MS,
        runsWhileHeld: true,
        work: (context) => runTranscriptCleanup(context, parts, recovery.writeRecovered),
      }),
      kit.worker({
        name: 'models',
        everyMs: MODELS_EVERY_MS,
        work: (context) => context.write((tx) => writeModelsTaken(tx, parts)),
      }),
      kit.worker({
        name: 'spent-runs',
        everyMs: SPENT_RUNS_EVERY_MS,

        // The end of a wait, so a stop of the last one ends the run at once.
        wakesOn: { subjectTypes: ['threads.wait'] },
        work: (context) => runSpentRuns(context, parts),
      }),
    ],
  });

  return {
    feature,

    // What rules for a task would cover, or null once it has ended.
    readTaskGrant: kit.readPort((tx, subject: SubjectRef) => readTaskGrant(tx, parts, subject)),

    // The type of a run, for a feature that keeps something about each.
    runType: RUN_SUBJECT_TYPE,

    pickTaskThreadID: kit.readPort(async (tx, threadID: string): Promise<string | null> => {
      const sharedID = pickTaskThreadID(threadID);

      if (sharedID === null) {
        return null;
      }

      const task = await tx.db
        .selectFrom('tasks_tasks')
        .select('is_ongoing')
        .where('task_id', '=', toTaskID(sharedID))
        .executeTakeFirst();

      return task?.is_ongoing === 0 ? sharedID : null;
    }),

    // The name of the task that a thread works for, or null for any other thread.
    readTaskName: kit.readPort(async (tx, threadID: string): Promise<string | null> => {
      if (!threadID.startsWith(toThreadID(''))) {
        return null;
      }

      const task = await readTask(tx, toTaskID(threadID));

      return task === null ? null : readTaskName(tx, task);
    }),

    // How many times in a row threads may wake each other. It is the one limit for the threads service
    // and for each feature whose sessions wake threads, such as coding.
    readWakeLimit: kit.readPort(async (tx): Promise<number> => {
      const limit = await readWakeLimit(tx);

      return limit.times;
    }),

    // The parts of nixie's own context that the task of a thread reads.
    readTaskContext: kit.readPort(async (tx, threadID: string): Promise<TaskContext> => {
      const frame = await readFrame(tx, threadID);

      return frame.context;
    }),

    // The model that the task of a thread asked for by name, or null for the usual one.
    readTaskModel: kit.readPort(async (tx, threadID: string): Promise<string | null> => {
      const task = await readThreadTask(tx, threadID);

      return task?.definition.model ?? null;
    }),

    // The skills that the task of a thread was given, by name.
    readTaskSkills: kit.readPort(async (tx, threadID: string): Promise<readonly string[]> => {
      const task = await readThreadTask(tx, threadID);

      return task?.definition.skills ?? [];
    }),

    // Whether the task of a thread may write the assistant's own notes. False for any other thread.
    readOwnNotesGrant: kit.readPort(async (tx, threadID: string): Promise<boolean> => {
      if (!threadID.startsWith(toThreadID(''))) {
        return false;
      }

      const task = await readThreadTask(tx, threadID);

      return task?.definition.ownNotes === true;
    }),
  };
}

async function readFrame(tx: ReadTx<TasksScope>, threadID: string): Promise<WorkFrame> {
  const task = await readThreadTask(tx, threadID);

  invariant(task !== null, 'a thread of tasks belongs to a task');

  const words = await readEventWords(tx, task.definition_event_id, parseDefinitionWords);

  return {
    name: words?.name ?? task.task_id,
    brief: words?.brief ?? '',
    isOngoing: task.is_ongoing === 1,
    context: task.definition.context,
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

// Only the user and the conversation move the next time of a task, because no task sets a schedule.
function canStop(homeID: string, by: Pick<ActionOrigin, 'actor' | 'cause'>): boolean {
  const threadID = findAskingThread(by.cause);

  return threadID === null || threadID === homeID;
}

// The conversation answers for every task, also for one that another task started.
async function readStarted(
  tx: ReadTx<TasksScope>,
  homeID: string,
  threadID: string,
): Promise<readonly StartedTask[]> {
  if (threadID !== homeID) {
    return [];
  }

  const rows = await tx.db
    .selectFrom('tasks_tasks')
    .select(['task_id', 'definition_event_id'])
    .orderBy('created_at_ms')
    .execute();

  return rows.map((row) => ({ taskID: row.task_id, eventID: row.definition_event_id }));
}
