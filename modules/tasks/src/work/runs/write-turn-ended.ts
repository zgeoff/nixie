import type { ModelTurnEnd, TurnFailure } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { CONVERSATION_ID, RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventText } from '../../state/read-event-text.ts';
import type { TaskItemRow, TaskRunRow, TasksScope } from '../../types.ts';
import { cutLastError } from '../messages/cut-last-error.ts';
import { readRun } from '../state/read-run.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { pickRunEnd } from './pick-run-end.ts';
import { writeRunEnded } from './write-run-ended.ts';
import { writeRunHeld } from './write-run-held.ts';

const CUT: TurnFailure = {
  text: 'It made as many model requests as one turn may, without finishing. Start it again with a narrower brief.',
  lastError: null,
};

// What the end of a turn makes of the task's run, in the commit that keeps the turn. The conversation
// hears a report, or why there is none, so a task never fails unseen.
export async function writeTurnEnded(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  end: ModelTurnEnd,
): Promise<void> {
  const run = end.run === null ? null : await readRun(tx, end.run.id);

  // The turn of a run that was stopped, or of a task that was forgotten, changes nothing.
  if (run?.state !== 'open') {
    return;
  }

  const task = await readTask(tx, run.task_id);

  invariant(task !== null, 'a run goes with its task');

  if (task.ending_event_id !== null) {
    await writeOwnEnd(tx, parts, task, run);

    return;
  }

  const questions = await tx.readOpenQuestions({ type: RUN_SUBJECT_TYPE, id: run.run_id });

  const picked = pickRunEnd({
    outcome: end.outcome,
    meter: run.limit_meter,
    openQuestions: questions.length,
    waiting: await parts.work.readWaiting(tx.wired, end.threadID),
  });

  await match(picked)
    .with('goes-on', () => Promise.resolve())
    .with('held', () => writeRunHeld(tx, parts, task, { runID: run.run_id, failure: end.failure }))
    .with('done', async () => {
      await writeReport(tx, parts, task, run);
      await writeRunEnded(tx, parts, run, 'done');
    })
    .with('failed', 'cut', async (failed) => {
      const failure = failed === 'cut' ? CUT : end.failure;

      await writeFailure(tx, parts, { task, run, failure });
      await writeQuestionsClosed(tx, run);
      await writeRunEnded(tx, parts, run, 'failed');
    })
    .exhaustive();
}

// The task ended itself during the turn. Its reason is its last message, in place of a report.
async function writeOwnEnd(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  run: TaskRunRow,
): Promise<void> {
  const reason =
    task.ending_event_id === null ? null : await readEventText(tx, task.ending_event_id, 'reason');

  await parts.messages.deliver(tx.wired, CONVERSATION_ID, 'ended', {
    key: `ended/${task.task_id}`,
    value: { name: await readTaskName(tx, task), reason: reason ?? '' },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: true,
    from: { thread: run.thread_id },
  });

  await writeQuestionsClosed(tx, run);
  await writeRunEnded(tx, parts, run, 'done');
}

// Nobody waits for what an ended run asked, so no answer runs it.
async function writeQuestionsClosed(tx: WriteTx<TasksScope>, run: TaskRunRow): Promise<void> {
  const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;

  const questions = await tx.readOpenQuestions(subject);

  if (questions.length > 0) {
    await tx.stopCause(subject);
  }
}

// A run that ends with nothing to say sends no report.
async function writeReport(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  run: TaskRunRow,
): Promise<void> {
  const text =
    run.reply_event_id === null ? null : await readEventText(tx, run.reply_event_id, 'text');

  if (text === null) {
    return;
  }

  await parts.messages.deliver(tx.wired, CONVERSATION_ID, 'report', {
    key: `report/${run.run_id}`,
    value: { name: await readTaskName(tx, task), text },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: true,
    from: { thread: run.thread_id },
  });
}

interface FailedRun {
  readonly task: TaskItemRow;
  readonly run: TaskRunRow;
  readonly failure: TurnFailure | null;
}

async function writeFailure(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  failed: FailedRun,
): Promise<void> {
  const failure = failed.failure;
  const lastError = failure?.lastError ?? null;

  await parts.messages.deliver(tx.wired, CONVERSATION_ID, 'failed', {
    key: `failed/${failed.run.run_id}`,
    value: {
      name: await readTaskName(tx, failed.task),
      text: failure?.text ?? 'nixie kept no reason.',
      lastError: lastError === null ? null : cutLastError(lastError),
    },
    copies: [{ type: TASK_SUBJECT_TYPE, id: failed.task.task_id }],
    wake: true,
    from: { thread: failed.run.thread_id },
  });
}
