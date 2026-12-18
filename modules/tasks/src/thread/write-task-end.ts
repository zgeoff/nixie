import type { Deliver, TurnEnded } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import type { QueuedSlotPorts } from '../jobs/write-queued-slot.ts';
import { renderLimitNotice } from '../limits/render-limit-notice.ts';
import { readTaskHop } from '../messages/read-task-hop.ts';
import { writeDelivery } from '../messages/write-task-message.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { TaskRow, TasksScope } from '../types.ts';
import { pickTaskEnd } from './pick-task-end.ts';
import type { TurnRun } from './types.ts';
import { writeRunEnd } from './write-run-end.ts';

export interface TaskEndPorts extends QueuedSlotPorts {
  readonly deliver: Deliver;
}

// A task's turn ends its run in the loop's transaction, unless a message that wakes the task came
// after the ones the turn read. A turn acts only for the run whose message opened it, so a stopped
// run's late turn can't reply as, or end, the job's next run.
export async function writeTaskEnd(
  tx: WriteTx<TasksScope>,
  ports: TaskEndPorts,
  run: TurnRun,
  end: TurnEnded,
): Promise<void> {
  // The loop ends an earlier run's turn through this run's thread, and that run already ended.
  // The loop ends an earlier run's turn through this run's thread, and that run already ended.
  if (end.scopeID !== undefined && end.scopeID !== run.runID) {
    return;
  }

  const row = await readTaskRow(tx, run.taskID);

  const subject = { type: TASK_SUBJECT_TYPE, id: run.taskID } as const;

  // The task was forgotten while this turn ran, so cleanup may now erase the thread for good.
  if (row === null) {
    await writeForgetReady(tx, run);

    return;
  }

  // The turn wrote to the transcript after the task ended, so its cleanup runs again.
  if (row.state !== 'running' && row.state !== 'limited') {
    await tx.append({ kind: 'tasks.cleanup-due', subject });

    return;
  }

  // A stopped run's turn ended after the job's next run opened; that run's own turn ends it.
  if (row.run_event_id !== run.runEventID) {
    return;
  }

  // The user's interrupt ends the turn and not the work: the run waits for its next message.
  if (ports.runs !== null && end.outcome === 'interrupted') {
    return;
  }

  const storedName = await readEventText(tx, row.started_event_id, 'name');

  const name = storedName ?? run.taskID;

  const readMessageID = await writeReadMark(tx, row, run);

  const unread = end.outcome === 'finished' ? await countUnread(tx, ports, row, readMessageID) : 0;

  // A run held at its limit with work left keeps it and waits for the owner, who hears of it once.
  // One whose final answer came on the request that reached the limit is done, and reports.
  if (row.state === 'limited' && (end.outcome !== 'finished' || unread > 0)) {
    await writeLimitNotice(tx, ports.deliver, row, { name, turnID: end.turnID });

    return;
  }

  // An unread wake keeps the run going for another turn.
  if (unread > 0) {
    return;
  }

  const runRef = { type: RUN_SUBJECT_TYPE, id: run.runID } as const;

  const heldCalls = await tx.readOpenQuestionCount(runRef);

  // A call that waits for the owner keeps the run, as v1 kept a task waiting until the owner
  // decided. The answer reaches the task's thread.
  if (end.outcome === 'finished' && heldCalls > 0) {
    return;
  }

  // A run that ends withdraws its calls' questions, so no answer runs a call nobody waits for.
  if (heldCalls > 0) {
    await tx.stopCause(runRef);
  }

  const reply =
    row.reply_event_id === null ? null : await readEventText(tx, row.reply_event_id, 'text');

  const taskEnd = pickTaskEnd(end.outcome, name, reply);
  const reportHop = taskEnd.notice === null ? undefined : (await readTaskHop(tx, row)) + 1;

  if (taskEnd.notice !== null) {
    await writeDelivery(tx, ports.deliver, {
      key: `${run.taskID}:${end.turnID}`,
      text: taskEnd.notice,
      source: subject,
    });
  }

  await writeRunEnd(tx, ports, {
    taskID: run.taskID,
    jobID: row.job_id,
    state: taskEnd.state,
    reportHop,
  });
}

async function writeForgetReady(tx: WriteTx<TasksScope>, run: TurnRun): Promise<void> {
  const marker = await tx.db
    .selectFrom('tasks_forgets')
    .select('task_id')
    .where('task_id', '=', run.taskID)
    .executeTakeFirst();

  if (marker === undefined) {
    return;
  }

  await tx.append({
    kind: 'tasks.forget-ready',
    subject: { type: RUN_SUBJECT_TYPE, id: run.runID },
    clear: { taskID: run.taskID },
  });
}

async function writeReadMark(
  tx: WriteTx<TasksScope>,
  row: TaskRow,
  run: TurnRun,
): Promise<string | null> {
  if (run.readMessageID === null || run.readMessageID === row.read_message_id) {
    return row.read_message_id;
  }

  await tx.append({
    kind: 'tasks.read',
    subject: { type: TASK_SUBJECT_TYPE, id: row.task_id },
    clear: { runEventID: row.run_event_id, messageID: run.readMessageID },
  });

  return run.readMessageID;
}

async function countUnread(
  tx: WriteTx<TasksScope>,
  ports: TaskEndPorts,
  row: TaskRow,
  readMessageID: string | null,
): Promise<number> {
  if (ports.runs !== null) {
    return ports.runs.readWaiting(tx, row.task_id);
  }

  const waiting = await readUnreadWake(tx, row, readMessageID);

  return waiting.length;
}

async function readUnreadWake(
  tx: WriteTx<TasksScope>,
  row: TaskRow,
  readMessageID: string | null,
): Promise<string[]> {
  const wakes = await tx.db
    .selectFrom('tasks_messages')
    .select('message_id')
    .where('to_task', '=', row.task_id)
    .where('run_event_id', '=', row.run_event_id)
    .where('state', '=', 'sent')
    .where('kind', '=', 'message')
    .where('wakes', '=', 1)
    .orderBy(sql`rowid`)
    .execute();

  const ids = wakes.map((wake) => wake.message_id);
  const readAt = readMessageID === null ? -1 : ids.indexOf(readMessageID);

  return ids.slice(readAt + 1);
}

interface LimitTurn {
  readonly name: string;
  readonly turnID: string;
}

async function writeLimitNotice(
  tx: WriteTx<TasksScope>,
  deliver: Deliver,
  row: TaskRow,
  turn: LimitTurn,
): Promise<void> {
  if (row.limit_meter === null) {
    return;
  }

  await writeDelivery(tx, deliver, {
    key: `${row.task_id}:limit:${turn.turnID}`,
    text: renderLimitNotice(turn.name, {
      meter: row.limit_meter,
      usedTurns: row.used_turns,
      limitTurns: row.limit_turns,
    }),
    source: { type: TASK_SUBJECT_TYPE, id: row.task_id },
  });
}

// Counts the turn against its run, as v1 counted each turn's end, and returns the run's count.
// The messages that wake the task and came after the newest one its thread read.
// Keeps how far the turn read, so a restart still knows which wakes it never saw.
