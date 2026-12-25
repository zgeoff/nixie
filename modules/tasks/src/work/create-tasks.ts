import { agent } from '@heynixie/agent';
import type { ModelReply } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx, SubjectRef, WriteTx } from '@heynixie/kernel';
import { findAskingThread, threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { DEFAULT_SLOTS, TASK_SUBJECT_TYPE } from '../constants.ts';
import { buildListQuestions } from '../operations/build-list-questions.ts';
import type { StartedTask } from '../operations/build-list-questions.ts';
import { buildReadLimits } from '../operations/build-read-limits.ts';
import { buildSetLimits } from '../operations/build-set-limits.ts';
import { tasksSettings } from '../settings/tasks-settings.ts';
import { readEventWords } from '../state/read-event-words.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { TasksScope, TasksTables } from '../types.ts';
import { runTranscriptCleanup } from './cleanup/run-transcript-cleanup.ts';
import { CLEANUP_EVERY_MS, PRICES_EVERY_MS, TASK_KINDS } from './constants.ts';
import { readTaskGrant } from './grant/read-task-grant.ts';
import { writeCardAnswered } from './grant/write-card-answered.ts';
import { TASK_MESSAGE_TYPES } from './messages/task-message-types.ts';
import { buildAskAgain } from './operations/build-ask-again.ts';
import { buildChangeTask } from './operations/build-change-task.ts';
import { buildCreateTask } from './operations/build-create-task.ts';
import { buildEndTask } from './operations/build-end-task.ts';
import { buildForgetTask } from './operations/build-forget-task.ts';
import { buildListNotices } from './operations/build-list-notices.ts';
import { buildListRuns } from './operations/build-list-runs.ts';
import { buildListTasks } from './operations/build-list-tasks.ts';
import { buildMessageTask } from './operations/build-message-task.ts';
import { buildPostToTask } from './operations/build-post-to-task.ts';
import { buildRaiseLimits } from './operations/build-raise-limits.ts';
import { buildReadTask } from './operations/build-read-task.ts';
import { buildReadUnwoken } from './operations/build-read-unwoken.ts';
import { buildSendTaskMessage } from './operations/build-send-task-message.ts';
import { buildStopTask } from './operations/build-stop-task.ts';
import { buildUndoChange } from './operations/build-undo-change.ts';
import { writeModelsTaken } from './runs/write-models-taken.ts';
import { writePricesFound } from './runs/write-prices-found.ts';
import { writeRequestMetered } from './runs/write-request-metered.ts';
import { writeRunOpened } from './runs/write-run-opened.ts';
import { writeTurnEnded } from './runs/write-turn-ended.ts';
import { WORK_MIGRATIONS } from './schema/work-migrations.ts';
import { parseDefinitionWords } from './state/parse-definition-words.ts';
import { readTaskName } from './state/read-task-name.ts';
import { readTask } from './state/read-task.ts';
import { readThreadTask } from './state/read-thread-task.ts';
import { toTaskID } from './state/to-task-id.ts';
import { WORK_PROJECTION } from './state/work-projection.ts';
import { writeFired } from './triggers/write-fired.ts';
import { writeWaitBroken } from './triggers/write-wait-broken.ts';
import type {
  CreateTasksOptions,
  SummaryTarget,
  TaskAnswer,
  TaskContext,
  TaskParts,
  WorkFrame,
} from './types.ts';

// Background tasks, each on threads that a model runs. A one-off task opens a clean thread for each
// of its runs, and an ongoing one keeps its one thread. What starts a task is a trigger, which tasks
// never looks into.
export function createTasks(options: CreateTasksOptions) {
  const renderCompaction = options.renderCompaction;

  const readSystem = async (tx: ReadTx<TasksScope>, threadID: string): Promise<string> => {
    const frame = await readFrame(tx, threadID);

    return options.renderSystem(tx.wired, frame);
  };

  const readCompaction = async (
    tx: ReadTx<TasksScope>,
    threadID: string,
    summary: SummaryTarget,
  ): Promise<string> => {
    invariant(renderCompaction !== undefined, 'the agent asks only for words that are given');

    const frame = await readFrame(tx, threadID);

    return renderCompaction(tx.wired, frame, summary);
  };

  const work = agent.modelThreads.use<TasksScope>({
    slots: options.slots ?? DEFAULT_SLOTS,
    renderSystem: readSystem,
    ...(renderCompaction === undefined ? {} : { renderCompaction: readCompaction }),
    onWoken: async (tx, threadID) => {
      const task = await readTask(tx, toTaskID(threadID));

      invariant(task !== null, 'a thread of tasks belongs to a task');

      await writeRunOpened(tx, parts, task, { threadID, startedBy: null });
    },
    onReplied: async (tx, reply) => {
      await writeReplied(tx, reply);

      return [{ type: TASK_SUBJECT_TYPE, id: toTaskID(reply.threadID) }];
    },
    onTurnEnded: (tx, end) => writeTurnEnded(tx, parts, end),
    onRequestEnded: (tx, end) => writeRequestMetered(tx, options.findPrice, end),
  });

  const kit = defineFeature<TasksTables>()({
    name: 'tasks',
    subjects: {
      task: { shortIDPrefix: 'tsk', forget: 'plain' },
      run: { shortIDPrefix: 'trn', forget: 'plain' },

      // Forgetting the settings takes the user's limits away, so each task runs with none.
      settings: { shortIDPrefix: 'tse', forget: 'widens' },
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
      'tasks.ask-again': kit.operation(buildAskAgain(parts)),
      'tasks.notices': kit.operation(buildListNotices(parts)),
      'tasks.undo': kit.operation(buildUndoChange(parts)),
      'tasks.read-unwoken': kit.operation(buildReadUnwoken()),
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
      'tasks.raise-limits': kit.operation(buildRaiseLimits(parts)),
      'tasks.limits': kit.operation(buildReadLimits()),
      'tasks.set-limits': kit.operation(buildSetLimits(parts)),
    },
    projections: [kit.projection(WORK_PROJECTION), kit.projection(tasksSettings.projection)],
    workers: [
      kit.worker({
        name: 'cleanup',
        everyMs: CLEANUP_EVERY_MS,
        runsWhileHeld: true,
        work: (context) => runTranscriptCleanup(context, parts),
      }),
      kit.worker({
        name: 'prices',
        everyMs: PRICES_EVERY_MS,
        work: (context) =>
          context.write(async (tx) => {
            await writeModelsTaken(tx, parts);
            await writePricesFound(tx, parts);
          }),
      }),
    ],
  });

  return {
    feature,

    // What rules for a task would cover, or null once it has ended.
    readTaskGrant: kit.readPort((tx, subject: SubjectRef) => readTaskGrant(tx, parts, subject)),

    // Hears what became of the card for a task, in the commit that settles it.
    recordGrantAnswer: kit.port((tx, answered: TaskAnswer) =>
      writeCardAnswered(tx, parts, answered),
    ),

    // The name of the task that a thread works for, or null for any other thread.
    readTaskName: kit.readPort(async (tx, threadID: string): Promise<string | null> => {
      if (!threadID.startsWith(toThreadID(''))) {
        return null;
      }

      const task = await readTask(tx, toTaskID(threadID));

      return task === null ? null : readTaskName(tx, task);
    }),

    // Whether the open run of a thread has a dollar limit, so its model needs a known price.
    needsPrice: kit.readPort(async (tx, threadID: string): Promise<boolean> => {
      const run = await tx.db
        .selectFrom('tasks_runs')
        .select('limit_dollars')
        .where('thread_id', '=', threadID)
        .where('state', '=', 'open')
        .executeTakeFirst();

      return typeof run?.limit_dollars === 'number';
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

    // The skills that the task of a thread is held to, by name, or all of them.
    readTaskSkills: kit.readPort(
      async (tx, threadID: string): Promise<readonly string[] | 'all'> => {
        const task = await readThreadTask(tx, threadID);

        // A thread of a task that nothing knows is held to none.
        return task === null ? [] : (task.definition.skills ?? 'all');
      },
    ),

    // Whether the task of a thread may write the assistant's own notes.
    readOwnNotesGrant: kit.readPort(async (tx, threadID: string): Promise<boolean> => {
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
    copies: [],
    payload: { text: reply.text },
  });
}

// Whoever may stop a task may move its next time: the user and the conversation, and no task.
function canStop(homeID: string, by: Pick<ActionOrigin, 'actor' | 'cause'>): boolean {
  const threadID = findAskingThread(by.cause);

  return threadID === null || threadID === homeID;
}

// The conversation starts every task, so no other thread started one.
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
