import { done, field, invalid, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { READS_TASKS, RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { taskIDField } from '../../inputs/task-id-field.ts';
import { pickEventWords } from '../../state/pick-event-words.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { passedView } from '../passed/passed-view.ts';
import { readPassed } from '../passed/read-passed.ts';
import { parseFailurePayload } from '../state/parse-failure-payload.ts';
import { parseRepliedPayload } from '../state/parse-replied-payload.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { cutToLine } from '../view/cut-to-line.ts';
import { startedByView, usedView } from '../view/task-view.ts';
import { toStartedByView } from '../view/to-started-by-view.ts';
import { toUsedView } from '../view/to-used-view.ts';
import { notFoundRefusal } from './change-refusal.ts';

const DEFAULT_RUNS_PER_PAGE = 50;
const runOutcome = z.enum(['done', 'failed', 'stopped']);

const listRunsInput = z.strictObject({
  taskID: taskIDField.exactOptional().describe('Only the runs of this task. Leave it out for all.'),
  outcome: runOutcome.exactOptional().describe('Only the runs that ended this way.'),
  since: field.time().exactOptional().describe('Only the runs that ended at this time or later.'),
  cursor: z
    .string()
    .regex(/^\d+$/u, { error: 'give cursor as the last page gave it' })
    .exactOptional()
    .describe('The cursor of the page before, to read on from there.'),
  runID: field
    .id('tasks.run')
    .exactOptional()
    .describe('One run that ended, with its whole report. Leave out every other field with it.'),
});

type ListRunsInput = z.infer<typeof listRunsInput>;

const runView = z.object({
  runID: field.id('tasks.run'),
  taskID: field.id('tasks.task'),
  name: z.string(),
  threadID: z.string(),
  outcome: runOutcome,

  // Why it failed, or null. It can hold what a provider said, so a surface marks it.
  failure: field.outsideText().nullable(),
  ...usedView.shape,

  // The first line of its report, or the whole of it for one run. It can repeat what the task read
  // outside, so a surface marks it.
  report: field.outsideText().nullable(),
  isReportCut: z.boolean(),
  openedAtMs: field.time(),
  endedAtMs: field.time().nullable(),
  startedBy: startedByView.nullable(),
});

const taskPassedView = passedView.extend({ taskID: field.id('tasks.task'), name: z.string() });

const listRunsOutput = z.object({
  runs: z.array(runView),

  // The times that came late or were skipped, on the first page alone.
  passed: z.array(taskPassedView),
  cursor: z.string().nullable(),
});

export function buildListRuns(
  parts: TaskParts,
): Operation<
  TasksScope,
  ListRunsInput,
  z.infer<typeof listRunsOutput>,
  z.infer<typeof notFoundRefusal>
> {
  const runsPerPage = parts.options.runsPerPage ?? DEFAULT_RUNS_PER_PAGE;

  invariant(
    Number.isSafeInteger(runsPerPage) && runsPerPage > 0,
    'a page of past runs holds at least one run',
  );

  return {
    description: `Lists the past runs of the tasks, newest first, ${runsPerPage} at a time, each with how it ended, what it used, what started it and the first line of its report. passed lists the times that came late or were skipped, and why, from since on, or from the last 7 days. Use it to answer what a task did, or why it didn't run. Give a runID to read that run's whole report.`,
    toolName: 'tasks_runs',
    input: listRunsInput,
    content: [],
    output: listRunsOutput,
    refusal: notFoundRefusal,
    describeRefusal: () => 'There is no run with that ID that has ended.',
    impact: () => READS_TASKS,
    describe: () => ({ sentence: 'List the past runs of tasks', fields: [] }),
    check: (input) =>
      input.runID !== undefined && Object.keys(input).length > 1
        ? invalid(['runID'], 'leave out every other field when you give a runID')
        : undefined,
    apply: async (tx, input) => {
      if (input.runID !== undefined) {
        const rows = await tx.db
          .selectFrom('tasks_runs')
          .selectAll()
          .where('run_id', '=', input.runID)
          .where('state', '!=', 'open')
          .execute();

        if (rows.length === 0) {
          return refuse({ kind: 'not-found' } as const);
        }

        return done({ runs: await readRunViews(tx, rows, true), passed: [], cursor: null });
      }

      const rows = await readRunRows(tx, input, runsPerPage);

      const page = rows.slice(0, runsPerPage);
      const last = page.at(-1);

      return done({
        runs: await readRunViews(tx, page, false),
        passed: input.cursor === undefined ? await readPassedViews(tx, parts, input) : [],
        cursor: rows.length > page.length && last !== undefined ? String(last.opened_seq) : null,
      });
    },
  };
}

async function readRunViews(
  tx: ReadTx<TasksScope>,
  rows: readonly TaskRunRow[],
  isWhole: boolean,
): Promise<z.infer<typeof runView>[]> {
  const names = await readNames(
    tx,
    rows.map((row) => row.task_id),
  );

  const payloads = await tx.readPayloads(
    rows.flatMap((row) =>
      [row.report_event_id, row.failure_event_id].filter((eventID) => eventID !== null),
    ),
  );

  return rows.map((row) => {
    invariant(row.state !== 'open', 'only runs that ended are listed');

    const report =
      row.report_event_id === null
        ? null
        : pickEventWords(payloads.get(row.report_event_id), parseRepliedPayload);

    const failure =
      row.failure_event_id === null
        ? null
        : pickEventWords(payloads.get(row.failure_event_id), parseFailurePayload);

    const line = report === null ? null : cutToLine(report.text);

    return {
      runID: toSubjectID(row.run_id, RUN_SUBJECT_TYPE),
      taskID: toSubjectID(row.task_id, TASK_SUBJECT_TYPE),
      name: names.get(row.task_id) ?? row.task_id,
      threadID: row.thread_id,
      outcome: row.state,
      failure:
        failure === null ? null : [failure.text, failure.lastError].filter(Boolean).join(' '),
      ...toUsedView(row),
      report: (isWhole ? report?.text : line?.text) ?? null,
      isReportCut: !isWhole && line?.isCut === true,
      openedAtMs: row.opened_at_ms,
      endedAtMs: row.ended_at_ms,
      startedBy: toStartedByView(row),
    };
  });
}

async function readNames(
  tx: ReadTx<TasksScope>,
  taskIDs: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const names = new Map<string, string>();

  for (const taskID of new Set(taskIDs)) {
    const task = await readTask(tx, taskID);

    if (task !== null) {
      const name = await readTaskName(tx, task);

      names.set(taskID, name);
    }
  }

  return names;
}

function readRunRows(
  tx: ReadTx<TasksScope>,
  input: ListRunsInput,
  runsPerPage: number,
): Promise<TaskRunRow[]> {
  let query = tx.db
    .selectFrom('tasks_runs')
    .selectAll()
    .where('state', '!=', 'open')
    .orderBy('opened_seq', 'desc')
    .limit(runsPerPage + 1);

  if (input.taskID !== undefined) {
    query = query.where('task_id', '=', input.taskID);
  }

  if (input.outcome !== undefined) {
    query = query.where('state', '=', input.outcome);
  }

  if (input.since !== undefined) {
    query = query.where('ended_at_ms', '>=', input.since);
  }

  if (input.cursor !== undefined) {
    query = query.where('opened_seq', '<', Number(input.cursor));
  }

  return query.execute();
}

const PASSED_MOST = 100;
const PASSED_BACK_MS = 7 * 24 * 60 * 60 * 1000;

async function readPassedViews(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  input: ListRunsInput,
): Promise<z.infer<typeof listRunsOutput>['passed']> {
  const passed = await readPassed(tx, parts, {
    taskID: input.taskID ?? null,
    sinceMs: input.since ?? tx.nowMs - PASSED_BACK_MS,
    limit: PASSED_MOST,
  });

  const names = await readNames(
    tx,
    passed.map((time) => time.taskID),
  );

  return passed.map((time) => ({
    dueAtMs: time.dueAtMs,
    cameAtMs: time.cameAtMs,
    missed: time.missed,
    reason: time.reason,
    taskID: toSubjectID(time.taskID, TASK_SUBJECT_TYPE),
    name: names.get(time.taskID) ?? time.taskID,
  }));
}
