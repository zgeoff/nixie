import type { EventEnvelope, MemoryProjection, WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toThreadID } from '../../to-thread-id.ts';
import type { TasksScope } from '../../types.ts';
import { writeAskedEnded } from '../asks/write-asked-ended.ts';
import { TASK_KINDS } from '../constants.ts';
import { writeRulesSettled } from '../grant/write-rules-settled.ts';
import { toTaskID } from '../state/to-task-id.ts';
import { WORK_SCHEMAS } from '../state/work-schemas.ts';
import type { TaskParts } from '../types.ts';

interface PendingTask {
  readonly threadID: string | null;
  isEnded: boolean;
  readonly runs: Map<string, string>;
}

// A legacy copy can predate the stop and cleanup events but open with keys from after the forget.
// Replay keeps just the IDs needed to finish that work, even when the task never ran.
export function createTaskRecovery(parts: TaskParts) {
  const pending = new Map<string, PendingTask>();

  const remember = (event: EventEnvelope) => {
    const id = event.subject.id;
    const threadID = event.clear['threadID'];

    if (event.kind === TASK_KINDS.transcriptQueued || event.kind === TASK_KINDS.transcriptErased) {
      if (typeof threadID === 'string' && threadID.startsWith(toThreadID(''))) {
        const taskID = toTaskID(threadID);
        const task = pending.get(taskID);

        task?.runs.delete(threadID);

        if (task?.isEnded === true && task.runs.size === 0) {
          pending.delete(taskID);
        }
      }

      return;
    }

    if (event.kind === TASK_KINDS.runOpened && event.subject.type === RUN_SUBJECT_TYPE) {
      const opened = WORK_SCHEMAS.runOpened.safeParse(event.clear);

      if (opened.success && isTaskThread(opened.data.taskID, opened.data.threadID)) {
        pending.get(opened.data.taskID)?.runs.set(opened.data.threadID, id);
      }

      return;
    }

    if (event.subject.type !== TASK_SUBJECT_TYPE || event.payload.kind !== 'erased') {
      return;
    }

    if (event.kind === TASK_KINDS.created) {
      pending.set(id, {
        threadID: event.clear['isOngoing'] === true ? toThreadID(id) : null,
        isEnded: false,
        runs: new Map(),
      });
    }

    if (event.kind === TASK_KINDS.undone && event.clear['isReopened'] === true) {
      pending.set(id, {
        threadID: typeof threadID === 'string' && isTaskThread(id, threadID) ? threadID : null,
        isEnded: false,
        runs: pending.get(id)?.runs ?? new Map<string, string>(),
      });
    }

    const task = pending.get(id);

    if (event.kind === TASK_KINDS.ended && task !== undefined) {
      task.isEnded = true;

      if (task.runs.size === 0) {
        pending.delete(id);
      }
    }
  };

  const projection: MemoryProjection = {
    name: 'task-recovery',
    kinds: [
      TASK_KINDS.created,
      TASK_KINDS.ended,
      TASK_KINDS.undone,
      TASK_KINDS.runOpened,
      TASK_KINDS.transcriptQueued,
      TASK_KINDS.transcriptErased,
    ],
    apply: remember,
    forget: remember,
    clear: () => {
      pending.clear();
    },
  };

  return {
    projection,
    writeRecovered: async (tx: WriteTx<TasksScope>, limit: number) => {
      for (const [taskID, task] of pending.entries().take(limit)) {
        const subject = { type: TASK_SUBJECT_TYPE, id: taskID } as const;

        tx.afterCommit(() => {
          pending.delete(taskID);
        });

        const isErased = await tx.readIsErased(subject);

        if (!isErased) {
          continue;
        }

        if (!task.isEnded) {
          await writeMissingStop(tx, parts, taskID, task);
        }

        for (const [threadID, runID] of task.runs) {
          await tx.append({
            kind: TASK_KINDS.transcriptQueued,
            subject: { type: RUN_SUBJECT_TYPE, id: runID },
            clear: { threadID },
          });
        }
      }
    },
  };
}

function isTaskThread(taskID: string, threadID: string): boolean {
  return threadID === toThreadID(taskID) || threadID.startsWith(`${toThreadID(taskID)}/`);
}

async function writeMissingStop(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  taskID: string,
  task: PendingTask,
): Promise<void> {
  const threads = new Set(task.runs.keys());

  if (task.threadID !== null) {
    threads.add(task.threadID);
  }

  for (const threadID of threads) {
    const thread = await parts.messages.readThread(tx.wired, threadID);

    if (thread?.state === 'open') {
      const run = await parts.work.stop(tx.wired, threadID, { leave: 'ended' });

      if (run?.type === RUN_SUBJECT_TYPE) {
        await tx.append({
          kind: TASK_KINDS.runEnded,
          subject: { type: RUN_SUBJECT_TYPE, id: run.id },
          clear: { outcome: 'stopped' },
        });
      }
    }
  }

  await parts.waits.stop(tx.wired, taskID);
  await tx.withdrawQuestions({ type: TASK_SUBJECT_TYPE, id: taskID });

  await writeAskedEnded(tx, parts, taskID, { state: 'forgotten', stopperThreadID: null });
  await writeRulesSettled(tx, parts, taskID);
}
