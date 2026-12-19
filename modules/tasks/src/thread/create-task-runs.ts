import type { ModelThreads } from '@heynixie/agent';
import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import type { Threads } from '@heynixie/threads';
import { JOB_SUBJECT_TYPE, RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { RunOpenedClear, TasksScope } from '../types.ts';
import type { TASK_MESSAGES } from './task-messages.ts';

export interface TaskNote {
  readonly key: string;
  readonly text: string;
  readonly sender: string;
  readonly wake: boolean;

  // The task whose words these are, or null for the main thread's.
  readonly copies: readonly SubjectRef[];
}

export interface TaskRunEnd {
  readonly isStop: boolean;

  // true for a job's task, which rests until the job's next run.
  readonly rests: boolean;
}

// Each task as a thread, and each of its runs as a run of that thread.
export interface TaskRuns {
  readonly begin: (tx: WriteTx<TasksScope>, runID: string, opened: RunOpenedClear) => Promise<void>;
  readonly tell: (tx: WriteTx<TasksScope>, taskID: string, note: TaskNote) => Promise<void>;
  readonly note: (
    tx: WriteTx<TasksScope>,
    taskID: string,
    key: string,
    text: string,
  ) => Promise<void>;
  readonly end: (tx: WriteTx<TasksScope>, taskID: string, end: TaskRunEnd) => Promise<void>;
  readonly readWaiting: (tx: WriteTx<TasksScope>, taskID: string) => Promise<number>;
}

export function createTaskRuns(
  work: ModelThreads,
  threads: Threads<typeof TASK_MESSAGES>,
  operations: ReadonlySet<string>,
  always: readonly string[],
): TaskRuns {
  return {
    begin: async (tx, runID, opened) => {
      const threadID = toThreadID(opened.taskID);
      const task = { type: TASK_SUBJECT_TYPE, id: opened.taskID };

      const row = await readTaskRow(tx, opened.taskID);
      const known = await threads.readThread(tx.wired, threadID);

      if (row === null) {
        throw new Error(`the task ${opened.taskID} began a run before it was kept`);
      }

      if (known === null) {
        await work.open(tx.wired, {
          id: threadID,
          name: opened.taskID,
          cause: [
            task,
            ...(opened.jobID === null ? [] : [{ type: JOB_SUBJECT_TYPE, id: opened.jobID }]),
          ],
          ...(row.starter_thread === null ? {} : { startedBy: row.starter_thread }),
        });
      } else if (row.context === 'fresh') {
        await work.startFresh(tx.wired, threadID);
      }

      await work.begin(tx.wired, threadID, {
        run: { type: RUN_SUBJECT_TYPE, id: runID },
        operations: [
          ...parseToolsColumn(row.reach).filter((operation) => operations.has(operation)),
          ...always,
        ],
      });

      const words = await readEventText(tx, row.started_event_id, 'brief');

      await threads.deliver(tx.wired, threadID, 'brief', {
        key: `brief:${runID}`,
        value: { text: words ?? '' },
        copies: [task],
        wake: true,
      });
    },
    tell: async (tx, taskID, note) => {
      await threads.deliver(tx.wired, toThreadID(taskID), 'told', {
        key: note.key,
        value: { text: note.text, sender: note.sender },
        copies: [...note.copies, { type: TASK_SUBJECT_TYPE, id: taskID }],
        wake: note.wake,
      });
    },
    note: async (tx, taskID, key, text) => {
      await threads.deliver(tx.wired, toThreadID(taskID), 'noted', {
        key,
        value: { text },
        copies: [{ type: TASK_SUBJECT_TYPE, id: taskID }],
        wake: true,
      });
    },
    end: async (tx, taskID, end) => {
      const leave = end.rests ? 'resting' : 'ended';

      await (end.isStop
        ? work.stop(tx.wired, toThreadID(taskID), { leave })
        : work.finish(tx.wired, toThreadID(taskID), { leave }));
    },
    readWaiting: (tx, taskID) => work.readWaiting(tx.wired, toThreadID(taskID)),
  };
}
