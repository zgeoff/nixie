import type { WriteTx } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { FORGET_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { readTaskHop } from '../messages/read-task-hop.ts';
import { TASK_MESSAGE_TOOL } from '../messages/task-message-tool.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import { toThreadID } from '../to-thread-id.ts';
import type {
  Deliver,
  Dispatch,
  DispatchFor,
  RenderTaskSystem,
  ReplyItem,
  RunnableTask,
  TaskEndedOpen,
  TaskRepliedOpen,
  TaskRow,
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
  readonly system?: RenderTaskSystem | undefined;
  readonly dispatchFor: DispatchFor;
  readonly deliver: Deliver;
  readonly tools: readonly ToolSpec[];
  readonly turns: LiveTurns;
}

// A task's turn ends its run in the loop's transaction, unless a message that wakes the task came
// after the ones the turn read. A turn acts only for the run whose message opened it, so a stopped
// run's late turn can't act for, reply as, or end the job's next run.
export function buildTaskThread(ports: TaskThreadPorts, task: RunnableTask): Thread {
  const tools = [
    ...ports.tools.filter((tool) => task.tools.includes(tool.name)),
    TASK_MESSAGE_TOOL,
  ];

  const context =
    task.jobID === undefined ? { taskID: task.taskID } : { taskID: task.taskID, jobID: task.jobID };

  const taskDispatch = ports.dispatchFor(
    tools.map((tool) => tool.operation),
    context,
  );

  let runEventID = task.runEventID;

  return {
    ...(ports.system === undefined
      ? {}
      : { system: ports.system({ name: task.name, brief: task.brief }) }),
    threadID: toThreadID(task.taskID),
    receiptType: TASK_SUBJECT_TYPE,
    tools,
    read: async (afterMessageID) => {
      const inbox = await readInbox(ports, task.taskID, afterMessageID);

      // A run's message opens a turn, even one this pass opens after the last turn's end.
      if (
        inbox.read.kind === 'messages' &&
        inbox.read.messages.length > 0 &&
        inbox.runEventID !== null
      ) {
        runEventID = inbox.runEventID;

        ports.turns.add(task.taskID);
      }

      return inbox.read;
    },
    deliver: (tx, item) => {
      writeReply(tx, { taskID: task.taskID, runEventID }, item);

      return { kind: 'accepted', receipt: task.taskID };
    },
    dispatch: async (operation, input) => {
      if (!(await probeRunning(ports, { taskID: task.taskID, runEventID }))) {
        return { kind: 'denied', reason: 'the task has ended, so nixie sent nothing for it' };
      }

      // A task's message always comes from the task itself.
      if (operation === TASK_MESSAGE_TOOL.operation) {
        const sent = isRecord(input) ? { ...input, from: task.taskID } : input;

        return taskDispatch(operation, sent);
      }

      return taskDispatch(operation, input);
    },
    turnEnded: (tx, end) => {
      writeTaskEnd(tx, ports.deliver, { taskID: task.taskID, runEventID }, end);

      ports.turns.remove(task.taskID);
    },
  };
}

interface InboxRead {
  readonly read: ThreadRead;
  readonly runEventID: string | null;
}

async function readInbox(
  ports: TaskThreadPorts,
  taskID: string,
  afterMessageID: string | null,
): Promise<InboxRead> {
  const result = await readDispatch(ports)('tasks.inbox', { taskID, afterMessageID });

  if (result.kind !== 'done') {
    return {
      read: { kind: 'unavailable', reason: `tasks.inbox answered ${result.kind}` },
      runEventID: null,
    };
  }

  const messages = parseThreadMessages(result.value);
  const runEventID = isRecord(result.value) ? result.value['runEventID'] : undefined;

  if (messages === null || typeof runEventID !== 'string') {
    return { read: { kind: 'unavailable', reason: 'the task has ended' }, runEventID: null };
  }

  return { read: { kind: 'messages', messages }, runEventID };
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

  if (end.outcome === 'finished' && hasUnreadWake(tx, row)) {
    return;
  }

  const name = readEventText(tx, row.started_event_id, 'name') ?? taskID;
  const reply = row.reply_event_id === null ? null : readEventText(tx, row.reply_event_id, 'text');
  const taskEnd = pickTaskEnd(end.outcome, name, reply);
  const reportHop = taskEnd.notice === null ? undefined : readTaskHop(tx, row) + 1;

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
    const open: TaskEndedOpen =
      reportHop === undefined ? { state: taskEnd.state } : { state: taskEnd.state, reportHop };

    tx.append({ kind: 'tasks.ended', subject, open: { ...open }, payload: {} });

    return;
  }

  writeRunEnd(tx, { taskID, jobID: row.job_id, state: taskEnd.state, reportHop });
}

// A message that wakes the task and came after the newest one its thread read.
function hasUnreadWake(tx: WriteTx, row: TaskRow): boolean {
  return (
    tx.get(
      `SELECT 1 FROM tasks_messages
        WHERE to_task = ? AND run_event_id = ? AND state = 'sent' AND kind = 'message' AND wakes = 1
          AND rowid > COALESCE((SELECT rowid FROM tasks_messages WHERE message_id = ?), 0)`,
      row.task_id,
      row.run_event_id,
      row.read_message_id,
    ) !== undefined
  );
}
