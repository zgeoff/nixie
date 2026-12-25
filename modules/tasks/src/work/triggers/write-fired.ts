import type { WriteTx } from '@heynixie/kernel';
import type { Fired } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { writeAskedEnded } from '../asks/write-asked-ended.ts';
import { writeAsksReplied } from '../asks/write-asks-replied.ts';
import { LATE_MS, TASK_KINDS } from '../constants.ts';
import { readAncestorIDs } from '../grant/read-ancestor-ids.ts';
import { readEarlierStartMs } from '../runs/read-earlier-start-ms.ts';
import { writeOneOffOpened } from '../runs/write-one-off-opened.ts';
import { writeReport } from '../runs/write-report.ts';
import { writeRunClosed } from '../runs/write-run-closed.ts';
import { writeRunOpened } from '../runs/write-run-opened.ts';
import { writeStartedMessage } from '../runs/write-started-message.ts';
import { pickToldThreadID } from '../state/pick-told-thread-id.ts';
import { probeAtWork } from '../state/probe-at-work.ts';
import { readIdleRun } from '../state/read-idle-run.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { StartedBy, TaskItem, TaskParts } from '../types.ts';
import { writeTaskEnded } from '../write-task-ended.ts';
import { pickSkip } from './pick-skip.ts';
import { writeStartMissed } from './write-start-missed.ts';

// Picks the thread that hears what a task waited for. A one-off opens a new one for each firing, unless
// a run of it still works, which hears it then. An ongoing task has its own. A task that the user paused,
// or that is at its limit, lets the firing go by and keeps why.
export async function writeFired(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  fired: Fired,
): Promise<string | null | { readonly kind: 'busy' }> {
  const taskID = fired.key;

  const task = await readTask(tx, taskID);

  if (task?.state !== 'open' || task.ending_event_id !== null) {
    return null;
  }

  const open = await readOpenRuns(tx, taskID);
  const above = await readAncestorIDs(tx, taskID);

  // A run that waits for the user's card alone counts as one that works, so what comes joins it.
  const limited = open.filter((run) => run.is_card_held === 0 || run.limit_meter !== null);

  const state = await tx.readCauseState([
    ...[taskID, ...above].map((id) => ({ type: TASK_SUBJECT_TYPE, id })),
    ...limited.map((run) => ({ type: RUN_SUBJECT_TYPE, id: run.run_id })),
  ]);

  const idle = state.held === null ? await readIdleRun(tx, parts, task) : null;

  // What happens, such as a mail, may be what the run waits for, so only a time closes it.
  if (idle !== null && fired.whileRunning === 'wait') {
    await writeIdleRunEnded(tx, parts, task, idle);
  }

  const runs = await readOpenRuns(tx, taskID);

  const reason = pickSkip({
    heldBy: state.held?.scope ?? null,
    isRunning: await probeAtWork(tx, parts, runs),
    isIdle: idle !== null,
    whileRunning: fired.whileRunning,
  });

  if (reason === null) {
    const [working] = runs;

    return working === undefined ? writeStart(tx, parts, task, fired) : working.thread_id;
  }

  if (reason === 'busy') {
    return { kind: 'busy' };
  }

  await tx.append({
    kind: TASK_KINDS.skipped,
    subject: { type: TASK_SUBJECT_TYPE, id: taskID },
    clear: { waitID: fired.waitID, reason },
  });

  // Its only time went by, so nothing is left to start it.
  if (fired.isLast && task.is_ongoing === 0 && runs.length === 0) {
    await writeTaskEnded(tx, parts, taskID, 'skipped');
    await writeSkippedTold(tx, parts, task);
  }

  if (fired.isLast && task.is_ongoing === 1 && reason === 'held') {
    await writeStartMissed(tx, parts, task);
  }

  return null;
}

// Ends the run of a one-off that waits for nothing but what it set itself to wait for, and gives its
// report. It could wait for ever, and the task would never start again.
async function writeIdleRunEnded(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  run: TaskRunRow,
): Promise<void> {
  await writeReport(tx, parts, task, run);
  await writeAsksReplied(tx, parts, task, run);
  await writeRunClosed(tx, parts, run, { outcome: 'done', failure: null, isThreadOver: true });
  await writeAskedEnded(tx, parts, task.task_id, 'finished');
}

// Opens the run that the firing starts, and returns its thread.
async function writeStart(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  fired: Fired,
): Promise<string> {
  const on = task.definition.startsOn;

  invariant(on !== null, 'a task with a wait names its trigger');

  const startedBy: StartedBy = {
    on,
    dueAtMs: fired.dueAtMs,
    isLate: fired.dueAtMs !== null && tx.nowMs - fired.dueAtMs > LATE_MS,
  };

  const threadID = task.thread_id;

  if (threadID === null) {
    return writeOneOffOpened(tx, parts, task, startedBy);
  }

  const earlierAtMs = await readEarlierStartMs(tx, task.task_id);
  const runID = await writeRunOpened(tx, parts, task, { threadID, startedBy });

  await writeStartedMessage(tx, parts, task, { threadID, runID, earlierAtMs });

  return threadID;
}

// The task has ended, so whoever made it hears that it never ran.
async function writeSkippedTold(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
): Promise<void> {
  await parts.messages.deliver(tx.wired, parts.options.threadID, 'skipped', {
    key: `skipped/${task.task_id}`,
    value: { name: await readTaskName(tx, task) },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: true,
    about: pickToldThreadID(task, null),
  });
}
