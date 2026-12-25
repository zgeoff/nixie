import type { ReadTx } from '@heynixie/kernel';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { readOwnAsks } from '../asks/read-own-asks.ts';
import { readAwaited } from '../started/read-awaited.ts';
import { findTaskID } from '../state/find-task-id.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import type { TaskView } from './task-view.ts';

type WaitsFor = TaskView['waitsFor'];

// What a task waits for: the user's answer to its own card, and what its open run waits for, which is
// other cards, answers, the reports of tasks it started, and what it set itself to wait for.
export async function readWaitsFor(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  task: TaskItem,
  run: Pick<TaskRunRow, 'thread_id'> | null,
): Promise<WaitsFor> {
  const first: WaitsFor =
    task.card === 'waiting'
      ? [
          {
            kind: 'card',
            what: 'what it may do without asking',
            sinceMs: task.card_since_ms,
          },
        ]
      : [];

  return run === null ? first : [...first, ...(await readRunWaits(tx, parts, task, run))];
}

async function readRunWaits(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  task: TaskItem,
  run: Pick<TaskRunRow, 'thread_id'>,
): Promise<WaitsFor> {
  const taskID = task.task_id;

  const questions = await tx.readOpenQuestions({ type: TASK_SUBJECT_TYPE, id: taskID });
  const asks = await readOwnAsks(tx, taskID);
  const awaited = await readAwaited(tx, taskID);
  const ownWaits = await parts.work.countWaits(tx.wired, run.thread_id);

  // A task's cause names the tasks above it too, whose pages leave its cards out.
  const waitsFor: WaitsFor = questions
    .filter((question) => findTaskID(question.cause) === taskID)
    .map((question) => ({
      kind: 'card',
      what:
        question.description.kind === 'drawn'
          ? question.description.value.sentence
          : question.operation,
      sinceMs: question.raisedAtMs,
    }));

  for (const ask of asks) {
    const what = await readAskedName(tx, ask.asked);

    waitsFor.push({ kind: 'answer', what, sinceMs: ask.since_ms });
  }

  for (const one of awaited.filter(
    (waited) => !asks.some((ask) => ask.asked === waited.task.task_id),
  )) {
    waitsFor.push({
      kind: 'answer',
      what: await readTaskName(tx, one.task),
      sinceMs: one.run.opened_at_ms,
    });
  }

  if (ownWaits > 0) {
    waitsFor.push({ kind: 'trigger', what: 'something it set itself to wait for', sinceMs: null });
  }

  return waitsFor;
}

async function readAskedName(tx: ReadTx<TasksScope>, asked: string): Promise<string> {
  if (asked === CONVERSATION_ID) {
    return 'the conversation';
  }

  const task = await readTask(tx, asked);

  return task === null ? asked : readTaskName(tx, task);
}
