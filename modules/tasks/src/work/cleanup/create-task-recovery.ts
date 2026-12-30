import type { EventEnvelope, MemoryProjection, ReadTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toThreadID } from '../../to-thread-id.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { toTaskID } from '../state/to-task-id.ts';
import { WORK_SCHEMAS } from '../state/work-schemas.ts';

interface PendingTask {
  readonly threadID: string | null;
  isEnded: boolean;
  readonly runs: Set<string>;
}

// A legacy copy can predate the stop and cleanup events but open with keys from after the forget.
// Replay keeps just the IDs needed to finish that work, even when the task never ran.
export function createTaskRecovery() {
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
        pending.get(opened.data.taskID)?.runs.add(opened.data.threadID);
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
        runs: new Set(),
      });
    }

    if (event.kind === TASK_KINDS.undone && event.clear['isReopened'] === true) {
      pending.set(id, {
        threadID: typeof threadID === 'string' && isTaskThread(id, threadID) ? threadID : null,
        isEnded: false,
        runs: pending.get(id)?.runs ?? new Set<string>(),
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
    readErasedInboxes: async (tx: Pick<ReadTx<TasksScope>, 'readIsErased'>) => {
      const inboxIDs = new Set<string>();

      for (const [taskID, task] of pending) {
        if (!(await tx.readIsErased({ type: TASK_SUBJECT_TYPE, id: taskID }))) {
          continue;
        }

        if (task.threadID !== null) {
          inboxIDs.add(task.threadID);
        }

        for (const inboxID of task.runs.keys()) {
          inboxIDs.add(inboxID);
        }
      }

      return inboxIDs;
    },
  };
}

function isTaskThread(taskID: string, threadID: string): boolean {
  return threadID === toThreadID(taskID) || threadID.startsWith(`${toThreadID(taskID)}/`);
}
