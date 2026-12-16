import type { WriteTx } from '@heynixie/core';
import { FORGET_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import { toThreadID } from '../to-thread-id.ts';
import type {
  Deliver,
  Dispatch,
  DispatchFor,
  ReplyItem,
  RunnableTask,
  TaskEndedOpen,
  TaskRepliedOpen,
  Thread,
  ThreadRead,
  ToolSpec,
  TurnEnded,
} from '../types.ts';
import type { LiveTurns } from './build-live-turns.ts';
import { parseThreadMessages } from './parse-thread-messages.ts';
import { pickTaskEnd } from './pick-task-end.ts';
import { writeRunEnd } from './write-run-end.ts';

export interface TaskThreadPorts {
  readonly dispatchFor: DispatchFor;
  readonly deliver: Deliver;
  readonly tools: readonly ToolSpec[];
  readonly turns: LiveTurns;
}

// One task as a model loop thread. Its replies stay with the task, and its turn's end ends the run
// and tells the main thread, in the loop's transaction, so a kill can neither lose the end nor send
// it twice. A job's task rests between runs and keeps its thread, so each run sees the ones before.
export function buildTaskThread(ports: TaskThreadPorts, task: RunnableTask): Thread {
  const tools = ports.tools.filter((tool) => task.tools.includes(tool.name));

  const context =
    task.jobID === undefined ? { taskID: task.taskID } : { taskID: task.taskID, jobID: task.jobID };

  const taskDispatch = ports.dispatchFor(
    tools.map((tool) => tool.operation),
    context,
  );

  return {
    threadID: toThreadID(task.taskID),
    receiptType: TASK_SUBJECT_TYPE,
    tools,
    read: (afterMessageID) => readInbox(ports, task.taskID, afterMessageID),
    deliver: (tx, item) => {
      writeReply(tx, task.taskID, item);

      return { kind: 'accepted', receipt: task.taskID };
    },
    dispatch: async (operation, input) => {
      if (!(await probeRunning(ports, task.taskID))) {
        return { kind: 'denied', reason: 'the task has ended, so nixie sent nothing for it' };
      }

      return taskDispatch(operation, input);
    },
    turnEnded: (tx, end) => {
      writeTaskEnd(tx, ports.deliver, task.taskID, end);

      ports.turns.remove(task.taskID);
    },
  };
}

async function readInbox(
  ports: TaskThreadPorts,
  taskID: string,
  afterMessageID: string | null,
): Promise<ThreadRead> {
  const result = await readDispatch(ports)('tasks.inbox', { taskID, afterMessageID });

  if (result.kind !== 'done') {
    return { kind: 'unavailable', reason: `tasks.inbox answered ${result.kind}` };
  }

  const messages = parseThreadMessages(result.value);

  if (messages === null) {
    return { kind: 'unavailable', reason: 'the task has ended' };
  }

  return { kind: 'messages', messages };
}

const READ_OPERATIONS = ['tasks.runnable', 'tasks.inbox'] as const;

function readDispatch(ports: TaskThreadPorts): Dispatch {
  return ports.dispatchFor(READ_OPERATIONS);
}

// A reply to a task that ended while its turn ran stays out of the task's record.
function writeReply(tx: WriteTx, taskID: string, item: ReplyItem): void {
  const row = readTaskRow(tx, taskID);

  if (row === null || row.state !== 'running') {
    return;
  }

  const open: TaskRepliedOpen = { key: item.key, final: item.final };

  tx.append({
    kind: 'tasks.replied',
    subject: { type: TASK_SUBJECT_TYPE, id: taskID },
    open: { ...open },
    payload: { text: item.text },
  });
}

async function probeRunning(ports: TaskThreadPorts, taskID: string): Promise<boolean> {
  const result = await readDispatch(ports)('tasks.runnable', {});

  return (
    result.kind === 'done' &&
    Array.isArray(result.value) &&
    result.value.some(
      (task: unknown) =>
        typeof task === 'object' && task !== null && 'taskID' in task && task.taskID === taskID,
    )
  );
}

function writeTaskEnd(tx: WriteTx, deliver: Deliver, taskID: string, end: TurnEnded): void {
  const row = readTaskRow(tx, taskID);
  const subject = { type: TASK_SUBJECT_TYPE, id: taskID };

  // The task was forgotten while this turn ran, so cleanup may now erase the thread for good.
  if (row === null) {
    if (tx.get('SELECT 1 FROM tasks_forgets WHERE task_id = ?', taskID) !== undefined) {
      tx.append({
        kind: 'tasks.forget-ready',
        subject: { type: FORGET_SUBJECT_TYPE, id: taskID },
        payload: {},
      });
    }

    return;
  }

  // The turn wrote to the transcript after the task ended, so its cleanup runs again.
  if (row.state !== 'running') {
    tx.append({ kind: 'tasks.cleanup-due', subject, payload: {} });

    return;
  }

  const name = readEventText(tx, row.started_event_id, 'name') ?? taskID;
  const reply = row.reply_event_id === null ? null : readEventText(tx, row.reply_event_id, 'text');
  const taskEnd = pickTaskEnd(end.outcome, name, reply);

  if (taskEnd.notice !== null) {
    const received = deliver(tx, {
      key: `${taskID}:${end.turnID}`,
      text: taskEnd.notice,
      source: subject,
    });

    // A wait rolls back the end with the loop's turn end; the loop's next pass ends the turn again.
    if (received.kind === 'wait') {
      throw new Error(
        `the main thread asked the end of task ${taskID} to wait: ${received.reason}`,
      );
    }
  }

  if (row.job_id === null) {
    const open: TaskEndedOpen = { state: taskEnd.state };

    tx.append({ kind: 'tasks.ended', subject, open: { ...open }, payload: {} });

    return;
  }

  writeRunEnd(tx, { taskID, jobID: row.job_id, state: taskEnd.state });
}
