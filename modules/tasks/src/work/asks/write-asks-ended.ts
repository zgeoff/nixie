import type { WriteTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskAskRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import type { EndedAs } from '../messages/ended-as.ts';
import { readRun } from '../state/read-run.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';

// Closes questions that no answer will come to, and tells who asked. That wakes them, unless too many
// messages in a row did already.
export async function writeAsksEnded(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  asks: readonly TaskAskRow[],
  state: EndedAs,
): Promise<void> {
  for (const ask of asks) {
    const wakes = await writeAskerTold(tx, parts, ask, state);

    await tx.append({
      kind: TASK_KINDS.askClosed,
      subject: { type: RUN_SUBJECT_TYPE, id: ask.run_id },
      clear: { asked: ask.asked, why: 'ended', isUnheard: wakes === false },
    });
  }
}

// Whether the news wakes who asked, or null when it goes to nobody.
async function writeAskerTold(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  ask: TaskAskRow,
  state: EndedAs,
): Promise<boolean | null> {
  const run = await readRun(tx, ask.run_id);
  const asked = await readTask(tx, ask.asked);

  if (run?.state !== 'open' || asked === null) {
    return null;
  }

  // A forget would take a copy of the name with it, and the news.
  const isForgotten = state === 'forgotten';
  const name = isForgotten ? null : await readTaskName(tx, asked);

  const sender = await readSender(tx, ask.asked, state);

  const delivered = await parts.messages.deliver(tx.wired, run.thread_id, 'askEnded', {
    key: `ask-ended/${tx.newID()}`,
    value: { name, state },
    copies: isForgotten ? [] : [{ type: TASK_SUBJECT_TYPE, id: ask.asked }],
    wake: true,
    ...(sender === null ? {} : { from: { thread: sender } }),
  });

  return delivered.kind === 'accepted' ? delivered.wakes : null;
}

// The thread that ended the asked task: the one that stopped it, or else its own. The news counts as a
// message from there does, so tasks can't wake each other without end. null when a stop or a forget of
// yours ended it, or a missed time.
async function readSender(
  tx: WriteTx<TasksScope>,
  taskID: string,
  state: EndedAs,
): Promise<string | null> {
  if (state === 'stopped') {
    return findAskingThread(tx.action.cause);
  }

  if (state === 'forgotten' || state === 'skipped') {
    return null;
  }

  const newest = await tx.db
    .selectFrom('tasks_runs')
    .select('thread_id')
    .where('task_id', '=', taskID)
    .orderBy('opened_seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return newest?.thread_id ?? null;
}
