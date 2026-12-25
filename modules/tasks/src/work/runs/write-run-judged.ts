import type { TurnFailure, TurnOutcome } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { readOwnAsks } from '../asks/read-own-asks.ts';
import { cutLastError } from '../messages/cut-last-error.ts';
import { readOpenStarter } from '../started/read-open-starter.ts';
import { writeStarterTold } from '../started/write-starter-told.ts';
import { parseEndingPayload } from '../state/parse-ending-payload.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { pickRunEnd } from './pick-run-end.ts';
import { writeReport } from './write-report.ts';
import { writeRunEnded } from './write-run-ended.ts';
import { writeRunHeld } from './write-run-held.ts';

const CUT: TurnFailure = {
  text: 'It made as many model requests as one turn may, without finishing. Create it again with a narrower brief.',
  lastError: null,
};

export interface JudgedTurn {
  readonly run: TaskRunRow;
  readonly outcome: TurnOutcome;
  readonly failure: TurnFailure | null;
}

// What a run comes to once its newest turn is over. Whoever made the task hears a report, or why there
// is none, so a task never fails unseen.
export async function writeRunJudged(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  turn: JudgedTurn,
): Promise<void> {
  const run = turn.run;

  const questions = await tx.readOpenQuestions({ type: RUN_SUBJECT_TYPE, id: run.run_id });

  if (task.ending_event_id !== null) {
    await writeEndReason(tx, parts, task, run);
    await writeRunEnded(tx, parts, run, { outcome: 'done', failure: null });

    return;
  }

  const asks = await readOwnAsks(tx, task.task_id);

  const picked = pickRunEnd({
    outcome: turn.outcome,
    meter: run.limit_meter,
    openQuestions: questions.length,
    openAsks: asks.length,
    waiting: await parts.work.readWaiting(tx.wired, run.thread_id),

    // An ongoing task keeps its thread, and so what it set itself to wait for, from one run to the next.
    ownWaits: task.is_ongoing === 1 ? 0 : await parts.work.countWaits(tx.wired, run.thread_id),
  });

  await match(picked)
    .with('goes-on', () => Promise.resolve())
    .with('held', () => writeRunHeld(tx, parts, task, { runID: run.run_id, failure: turn.failure }))
    .with('reported-held', async () => {
      await writeReport(tx, parts, task, run);
      await writeRunHeld(tx, parts, task, { runID: run.run_id, failure: null });
    })
    .with('done', async () => {
      const isReported = await writeReport(tx, parts, task, run);

      if (!isReported) {
        await writeSilentEnd(tx, parts, task, run);
      }

      await writeRunEnded(tx, parts, run, { outcome: 'done', failure: null });
    })
    .with('failed', 'cut', async (failed) => {
      const failure = failed === 'cut' ? CUT : turn.failure;

      await writeFailure(tx, parts, { task, run, failure });
      await writeRunEnded(tx, parts, run, { outcome: 'failed', failure });
    })
    .exhaustive();
}

// The task ended itself during the turn. Its reason is its last message, in place of a report, and the
// conversation hears it once the task that started this one has ended.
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

  const name = await readTaskName(tx, task);

  const reason = words?.reason ?? '';

  const starter = await readOpenStarter(tx, task);

  if (starter !== null) {
    await writeStarterTold(tx, parts, task, {
      key: `ended/${task.task_id}`,
      news: { kind: 'ended', name, state: 'ended', reason },
      run,
      wake: true,
    });

    return;
  }

  await parts.messages.deliver(tx.wired, parts.options.threadID, 'ended', {
    key: `ended/${task.task_id}`,
    value: { name, reason },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: true,
    from: { thread: run.thread_id },
  });
}

// The task that started this one hears that no report comes.
async function writeSilentEnd(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  run: TaskRunRow,
): Promise<void> {
  await writeStarterTold(tx, parts, task, {
    key: `silent/${run.run_id}`,
    news: { kind: 'ended', name: await readTaskName(tx, task), state: 'finished', reason: null },
    run,
    wake: task.definition.report === 'wake',
  });
}

interface FailedRun {
  readonly task: TaskItem;
  readonly run: TaskRunRow;
  readonly failure: TurnFailure | null;
}

// A run that a trigger started tells of its failure whatever its report does, because nobody waits for
// it and would notice. The conversation hears it once the task that started this one has ended. So does
// a run of a task that another started, which never wakes the starter under none.
async function writeFailure(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  failed: FailedRun,
): Promise<void> {
  const task = failed.task;
  const run = failed.run;
  const lastError = failed.failure?.lastError ?? null;
  const report = run.started_on === null ? task.definition.report : 'wake';

  const starter = await readOpenStarter(tx, task);

  // What a starter would have heard of any other run stays on the task's page.
  const isKept = report === 'none' || (task.started_by !== null && run.started_on === null);

  if (starter === null && isKept) {
    return;
  }

  const value = {
    name: await readTaskName(tx, task),
    text: failed.failure?.text ?? "nixie doesn't know why.",
    lastError: lastError === null ? null : cutLastError(lastError),
  };

  if (starter !== null) {
    await writeStarterTold(tx, parts, task, {
      key: `failed/${run.run_id}`,
      news: { kind: 'failed', ...value },
      run,
      wake: report === 'wake',
    });

    return;
  }

  await parts.messages.deliver(tx.wired, parts.options.threadID, 'failed', {
    key: `failed/${run.run_id}`,
    value,
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: report === 'wake',
    from: { thread: run.thread_id },
  });
}
