import type { WriteTx } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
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

// A task's turn ends its run in the loop's transaction, so a kill can't lose the end or send it
// twice. A turn acts only for the run whose message opened it, so a stopped run's late turn can't act
// for, reply as, or end the job's next run.
export function buildTaskThread(ports: TaskThreadPorts, task: RunnableTask): Thread {
  const tools = ports.tools.filter((tool) => task.tools.includes(tool.name));

  const context =
    task.jobID === undefined ? { taskID: task.taskID } : { taskID: task.taskID, jobID: task.jobID };

  const taskDispatch = ports.dispatchFor(
    tools.map((tool) => tool.operation),
    context,
  );

  let runEventID = task.runEventID;

  return {
    threadID: toThreadID(task.taskID),
    receiptType: TASK_SUBJECT_TYPE,
    tools,
    read: async (afterMessageID) => {
      const read = await readInbox(ports, task.taskID, afterMessageID);

      const opened = read.kind === 'messages' ? read.messages.at(-1) : undefined;

      // A run's message opens a turn, even one this pass opens after the last turn's end.
      if (opened !== undefined) {
        runEventID = opened.messageID;

        ports.turns.add(task.taskID);
      }

      return read;
    },
    deliver: (tx, item) => {
      writeReply(tx, { taskID: task.taskID, runEventID }, item);

      return { kind: 'accepted', receipt: task.taskID };
    },
    dispatch: async (operation, input) => {
      if (!(await probeRunning(ports, { taskID: task.taskID, runEventID }))) {
        return { kind: 'denied', reason: 'the task has ended, so nixie sent nothing for it' };
      }

      return taskDispatch(operation, input);
    },
    turnEnded: (tx, end) => {
      writeTaskEnd(tx, ports.deliver, { taskID: task.taskID, runEventID }, end);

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

interface TurnRun {
  readonly taskID: string;
  readonly runEventID: string;
}

// A reply to a run that ended while its turn ran stays out of the task's record.
function writeReply(tx: WriteTx, run: TurnRun, item: ReplyItem): void {
  const taskID = run.taskID;
  const row = readTaskRow(tx, taskID);

  if (row === null || row.state !== 'running' || row.run_event_id !== run.runEventID) {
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

async function probeRunning(ports: TaskThreadPorts, run: TurnRun): Promise<boolean> {
  const result = await readDispatch(ports)('tasks.runnable', {});

  return (
    result.kind === 'done' &&
    Array.isArray(result.value) &&
    result.value.some(
      (task: unknown) =>
        isRecord(task) && task['taskID'] === run.taskID && task['runEventID'] === run.runEventID,
    )
  );
}

function writeTaskEnd(tx: WriteTx, deliver: Deliver, run: TurnRun, end: TurnEnded): void {
  const taskID = run.taskID;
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

  // A stopped run's turn ended after the job's next run opened; that run's own turn ends it.
  if (row.run_event_id !== run.runEventID) {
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
