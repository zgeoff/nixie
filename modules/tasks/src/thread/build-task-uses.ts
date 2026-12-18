import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { modelThreads } from '@heynixie/model-loop';
import type { ModelThreadsOptions } from '@heynixie/model-loop';
import { messages } from '@heynixie/threads';
import { DEFAULT_SLOTS } from '../constants.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { TasksOptions, TasksScope } from '../types.ts';
import type { LiveTurns } from './build-live-turns.ts';
import { TASK_MESSAGES } from './task-messages.ts';
import type { TurnRun } from './types.ts';

type Hooks = Required<
  Pick<ModelThreadsOptions<TasksScope>, 'replied' | 'turnEnded' | 'requestEnded'>
>;

const THREAD_PREFIX = 'tasks/';

// What tasks names in its uses: the threads a model runs for it, and the words it sends them. The
// hooks come after, because they write with what the uses give.
export function buildTaskUses(options: TasksOptions, turns: LiveTurns) {
  const connected: { hooks: Hooks | null } = { hooks: null };

  const readHooks = (): Hooks => {
    if (connected.hooks === null) {
      throw new Error('tasks ran a turn before its hooks were connected');
    }

    return connected.hooks;
  };

  const work = modelThreads<TasksScope>({
    kind: 'tasks',
    slots: options.slots ?? DEFAULT_SLOTS,
    setUp: async (tx, threadID) => {
      const taskID = threadID.slice(THREAD_PREFIX.length);

      const row = await readTaskRow(tx, taskID);

      turns.add(taskID);

      const name = row === null ? null : await readEventText(tx, row.started_event_id, 'name');
      const brief = row === null ? null : await readEventText(tx, row.started_event_id, 'brief');

      return {
        system:
          options.system?.({
            name: name ?? taskID,
            brief: brief ?? '',
            restsBetweenRuns: row !== null && row.job_id !== null,
          }) ?? '',
      };
    },
    replied: (tx, reply) => readHooks().replied(tx, reply),
    turnEnded: (tx, end) => readHooks().turnEnded(tx, end),
    requestEnded: (tx, end) => readHooks().requestEnded(tx, end),
  });

  return {
    uses: { work, threads: messages(TASK_MESSAGES) },
    connect: (hooks: Hooks) => {
      connected.hooks = hooks;
    },
  };
}

// The run a turn acts for, as the tasks tables name it.
export async function readTurnRun(
  tx: ReadTx<TasksScope>,
  threadID: string,
  run: SubjectRef | null,
): Promise<TurnRun> {
  const taskID = threadID.slice(THREAD_PREFIX.length);

  const row = await readTaskRow(tx, taskID);

  const runID = run?.id ?? '';

  return {
    taskID,
    runID,
    runEventID: row?.run_id === runID ? row.run_event_id : '',
    readMessageID: null,
  };
}
