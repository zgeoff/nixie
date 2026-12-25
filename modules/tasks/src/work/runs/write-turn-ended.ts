import type { ModelTurnEnd, TurnFailure } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { readOwnAsks } from '../asks/read-own-asks.ts';
import { writeAsksReplied } from '../asks/write-asks-replied.ts';
import { cutLastError } from '../messages/cut-last-error.ts';
import { parseEndingPayload } from '../state/parse-ending-payload.ts';
import { readRun } from '../state/read-run.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { pickRunEnd } from './pick-run-end.ts';
import { writeReport } from './write-report.ts';
import { writeRunEnded } from './write-run-ended.ts';
import { writeRunHeld } from './write-run-held.ts';

const CUT: TurnFailure = {
  text: 'It made as many model requests as one turn may, without finishing. Create it again with a narrower brief.',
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

  const questions = await tx.readOpenQuestions({ type: RUN_SUBJECT_TYPE, id: run.run_id });

  if (task.ending_event_id !== null) {
    await writeEndReason(tx, parts, task, run);
    await writeAsksReplied(tx, parts, task, run);
    await writeRunEnded(tx, parts, run, { outcome: 'done', failure: null });

    return;
  }

  const asks = await readOwnAsks(tx, task.task_id);

  const picked = pickRunEnd({
    outcome: end.outcome,
    meter: run.limit_meter,
    openQuestions: questions.length,
    openAsks: asks.length,
    waiting: await parts.work.readWaiting(tx.wired, end.threadID),

    // An ongoing task keeps its thread, and so what it set itself to wait for, from one run to the next.
    ownWaits: task.is_ongoing === 1 ? 0 : await parts.work.countWaits(tx.wired, end.threadID),
  });

  await match(picked)
    .with('goes-on', () => Promise.resolve())
    .with('held', () => writeRunHeld(tx, parts, task, { runID: run.run_id, failure: end.failure }))
    .with('reported-held', async () => {
      await writeReport(tx, parts, task, run);
      await writeRunHeld(tx, parts, task, { runID: run.run_id, failure: null });
    })
    .with('done', async () => {
      await writeReport(tx, parts, task, run);
      await writeAsksReplied(tx, parts, task, run);
      await writeRunEnded(tx, parts, run, { outcome: 'done', failure: null });
    })
    .with('failed', 'cut', async (failed) => {
      const failure = failed === 'cut' ? CUT : end.failure;

      await writeFailure(tx, parts, { task, run, failure });
      await writeRunEnded(tx, parts, run, { outcome: 'failed', failure });
    })
    .exhaustive();
}

// The task ended itself during the turn. Its reason is its last message, in place of a report.
async function writeEndReason(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  run: TaskRunRow,
): Promise<void> {
  const words =
    task.ending_event_id === null
      ? null
      : await readEventWords(tx, task.ending_event_id, parseEndingPayload);

  await parts.messages.deliver(tx.wired, parts.options.threadID, 'ended', {
    key: `ended/${task.task_id}`,
    value: { name: await readTaskName(tx, task), reason: words?.reason ?? '' },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: true,
    from: { thread: run.thread_id },
  });
}

interface FailedRun {
  readonly task: TaskItem;
  readonly run: TaskRunRow;
  readonly failure: TurnFailure | null;
}

// A run that a trigger started tells of its failure whatever its report does, because nobody waits for
// it and would notice.
async function writeFailure(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  failed: FailedRun,
): Promise<void> {
  const failure = failed.failure;
  const lastError = failure?.lastError ?? null;
  const report = failed.run.started_on === null ? failed.task.definition.report : 'wake';

  if (report === 'none') {
    return;
  }

  await parts.messages.deliver(tx.wired, parts.options.threadID, 'failed', {
    key: `failed/${failed.run.run_id}`,
    value: {
      name: await readTaskName(tx, failed.task),
      text: failure?.text ?? "nixie doesn't know why.",
      lastError: lastError === null ? null : cutLastError(lastError),
    },
    copies: [{ type: TASK_SUBJECT_TYPE, id: failed.task.task_id }],
    wake: report === 'wake',
    from: { thread: failed.run.thread_id },
  });
}
