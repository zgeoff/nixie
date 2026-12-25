import type { ReadTx } from '@heynixie/kernel';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { readOwnAsks } from '../asks/read-own-asks.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import type { TaskView } from './task-view.ts';

type WaitsFor = TaskView['waitsFor'];

// What the open run of a task waits for: the user's answer to its cards, the answers it asked for, and
// what it set itself to wait for. A card for the task's rules holds nothing up, so it is not among them.
export async function readWaitsFor(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  task: Pick<TaskItem, 'task_id'>,
  run: Pick<TaskRunRow, 'thread_id'> | null,
): Promise<WaitsFor> {
  if (run === null) {
    return [];
  }

  const taskID = task.task_id;

  const questions = await tx.readOpenQuestions({ type: TASK_SUBJECT_TYPE, id: taskID });
  const asks = await readOwnAsks(tx, taskID);
  const ownWaits = await parts.work.countWaits(tx.wired, run.thread_id);

  const waitsFor: WaitsFor = questions.map((question) => ({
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
