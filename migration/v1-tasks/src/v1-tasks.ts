import { EVENTS_OWNER } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { pickMissedRuns } from '@heynixie/tasks';
import type { CarriedJob, MissedRuns } from '@heynixie/tasks';
import type {
  ConversionItem,
  ConversionReport,
  ConversionResult,
  ConversionSession,
  FeatureImporter,
  ImportReport,
  Mismatch,
  StagedStore,
  TableAccount,
  V1Source,
} from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { collectJobMismatches } from './collect-job-mismatches';
import type { ConvertedJob, StagedJob } from './collect-job-mismatches';
import { collectTaskPlan } from './collect-task-plan';
import type { PlanOptions } from './collect-task-plan';
import { pickLimitChange } from './pick-limit-change';
import type { SetMeter } from './pick-limit-change';
import { pickScheduleInput } from './pick-schedule-input';
import { pickTextRangeIssue } from './pick-text-range-issue';
import { readV1TaskRunSection } from './read-v1-task-run-section';
import { readV1TaskSource } from './read-v1-task-source';
import type { Excluded, PlannedJob, TaskPlan, V1TaskSource } from './types';

export interface V1TasksOptions extends PlanOptions {
  // Called once in the conversion window with the v2 job ID of each converted v1 task schedule, by
  // its v1 definition ID, so the rules importer can name the jobs. A schedule that did not convert
  // has no entry.
  readonly onJobs: (jobIDs: ReadonlyMap<string, string>) => void;

  // Called with the job the conversion schedules next, just before it acts, and with null just
  // after. The conversion build's tasks feature reads it, so the job counts its slots from the time
  // v1 last handled the schedule and its task keeps the ID of the newest v1 task it ran as.
  readonly carryJob: (job: CarriedJob | null) => void;

  // Now, to count the runs that fell due since v1 last handled each schedule.
  readonly readNowMs: () => number;

  // The config.yaml v1 last started with, or null when the import was given none. The conversion
  // reads only its task run limits.
  readonly v1ConfigFile: string | null;
}

const TASK_TABLES = [
  'tasks',
  'task_runs',
  'task_messages',
  'task_waits',
  'timers',
  'task_definition_versions',
  'runtime_task_definitions',
] as const;

// Converts v1's armed task schedules into jobs through tasks.schedule, as whoever defined each one,
// and refuses v1 tasks still at work. A job carries on from v1's watermark on its newest v1 task's ID,
// and v1's runs of it stay in imported history.
export function v1Tasks(options: V1TasksOptions): FeatureImporter {
  const converted = new Map<string, ConvertedJob>();

  return {
    name: 'tasks',
    tables: [...TASK_TABLES],
    check: (source) => Promise.resolve(readPlan(source, options).refusals),
    run: (source) => Promise.resolve(readImportReport(source, options)),
    convert: (source, session) => runConversion(source, session, options, converted),
    verify: (_source, target) => readMismatches(target, converted),
  };
}

// A source missing a table or column the importer reads is damaged. Check reports it as a refusal,
// so the import stops before any write.
function readPlan(
  source: V1Source,
  options: V1TasksOptions,
): TaskPlan & { readonly data: V1TaskSource | null } {
  let data: V1TaskSource;

  try {
    data = readV1TaskSource(source);
  } catch (error) {
    if (
      !(error instanceof TypeError) &&
      !(error instanceof Error && error.name === 'SQLiteError')
    ) {
      throw error;
    }

    return {
      data: null,
      jobs: [],
      refusals: [
        {
          code: 'source-damaged',
          detail: `the v1 task tables can't be read: ${error.message}. Restore the v1 data from a backup taken by v1, and import again.`,
        },
      ],
      excluded: [],
    };
  }

  return { ...collectTaskPlan(data, options), data };
}

// The tasks importer writes no state of its own: its jobs come in through the conversion window.
function readImportReport(source: V1Source, options: V1TasksOptions): ImportReport {
  const plan = readPlan(source, options);

  if (plan.refusals.length > 0) {
    throw new Error(
      `run called on a source that check refused: ${plan.refusals.map((refusal) => refusal.code).join(', ')}`,
    );
  }

  const spent = plan.jobs.filter((job) => isSpentOneShot(job)).length;

  const excluded = [
    ...plan.excluded,
    ...(spent === 0
      ? []
      : [
          {
            table: 'trigger_definitions',
            rows: spent,
            reason: 'a one-time task schedule that already ran; its run stays in imported history',
          },
        ]),
  ];

  return {
    counts: { 'tasks.jobsPlanned': plan.jobs.length - spent },
    accounted: collectRunAccounts(excluded),
    excluded,
  };
}

// A one-time schedule whose time v1 already handled has nothing left to run.
function isSpentOneShot(job: PlannedJob): boolean {
  const at = isRecord(job.trigger) ? job.trigger['at'] : undefined;

  return typeof at === 'string' && job.afterMs >= Date.parse(at);
}

// The run imports no row: each row of the tasks tables, and each task row of the trigger tables
// the reminders importer claims, is skipped with its reason, except the armed schedules the
// conversion accounts for.
function collectRunAccounts(excluded: readonly Excluded[]): Record<string, TableAccount> {
  const tables = [...TASK_TABLES, 'trigger_definitions', 'trigger_keys'];

  return Object.fromEntries(
    tables.map((table) => [
      table,
      {
        kind: 'rows',
        imported: 0,
        skipped: excluded
          .filter((entry) => entry.table === table)
          .reduce((sum, entry) => sum + entry.rows, 0),
        pending: 0,
        unrepresentable: 0,
      },
    ]),
  );
}

interface ConversionOutcome {
  readonly list: 'applied' | 'pending' | 'unrepresentable';
  readonly detail: string;
  readonly jobID: string | null;
}

async function runConversion(
  source: V1Source,
  session: ConversionSession,
  options: V1TasksOptions,
  converted: Map<string, ConvertedJob>,
): Promise<ConversionReport> {
  const plan = readPlan(source, options);

  const lists: Record<ConversionOutcome['list'], ConversionItem[]> = {
    applied: [],
    pending: [],
    unrepresentable: [],
  };

  const counts = { applied: 0, pending: 0, unrepresentable: 0 };

  const jobIDs = new Map<string, string>();
  const keptTaskIDs = new Set<string>();

  const soleTaskIDs = collectSoleTaskIDs(plan.jobs);

  for (const limit of await writeLimitChange(session, options.v1ConfigFile)) {
    lists[limit.list].push(limit.item);
  }

  for (const job of plan.jobs.filter((planned) => !isSpentOneShot(planned))) {
    const what = `v1 task schedule ${job.definitionID}`;
    const picked = pickScheduleInput(job.trigger, readEpochOffsetMinutes(job, options.ownerZone));

    if (picked.kind === 'unrepresentable') {
      lists.unrepresentable.push({ what, detail: picked.reason });

      counts.unrepresentable += 1;
      continue;
    }

    const textIssue = pickTextRangeIssue(job);

    if (textIssue !== null) {
      lists.unrepresentable.push({ what, detail: textIssue });

      counts.unrepresentable += 1;
      continue;
    }

    const taskID = job.taskID !== null && soleTaskIDs.has(job.taskID) ? job.taskID : null;

    const result = await writeCarriedAct(session, options, job, {
      carried: { afterMs: job.afterMs, taskID },
      input: buildScheduleInput(job, picked.input),
    });

    const outcome = pickConversionOutcome(result);

    if (outcome.jobID !== null) {
      jobIDs.set(job.definitionID, outcome.jobID);

      if (taskID !== null) {
        keptTaskIDs.add(taskID);
      }

      converted.set(outcome.jobID, {
        definitionID: job.definitionID,
        tools: job.tools,
        trigger: picked.input,
        afterMs: job.afterMs,
        taskID,
      });
    }

    const missed =
      outcome.jobID === null
        ? null
        : pickMissedRuns({
            jobID: outcome.jobID,
            given: picked.input,
            afterMs: job.afterMs,
            nowMs: options.readNowMs(),
            ownerZone: options.ownerZone ?? 'UTC',
          });

    const idleMinutes =
      'schedule' in picked.input ? (picked.input.schedule.idleMinutes ?? null) : null;

    const detail = formatOutcomeDetail(outcome, job.afterMs, missed, idleMinutes);

    lists[outcome.list].push({ what, detail });

    counts[outcome.list] += 1;
  }

  options.onJobs(jobIDs);
  lists.unrepresentable.push(...collectUnkeptTasks(plan.jobs, keptTaskIDs, soleTaskIDs));

  return {
    ...lists,
    accounted: {
      trigger_definitions: {
        kind: 'rows',
        imported: counts.applied,
        skipped: 0,
        pending: counts.pending,
        unrepresentable: counts.unrepresentable,
      },
    },
  };
}

// The v1 tasks that exactly one schedule ran as last, so one job can keep each one's ID.
function collectSoleTaskIDs(jobs: readonly PlannedJob[]): Set<string> {
  const taskIDs = jobs.flatMap((job) => (job.taskID === null ? [] : [job.taskID]));

  return new Set(
    taskIDs.filter((taskID) => taskIDs.indexOf(taskID) === taskIDs.lastIndexOf(taskID)),
  );
}

interface LimitItem {
  readonly list: ConversionOutcome['list'];
  readonly item: ConversionItem;
}

const LIMITS_WHAT = 'v1 task run limits';

// Sets v1's task run limits as the owner, all at once, so a refusal leaves every limit as it was.
async function writeLimitChange(
  session: ConversionSession,
  v1ConfigFile: string | null,
): Promise<readonly LimitItem[]> {
  const section = await readV1TaskRunSection(v1ConfigFile);

  if (section.kind === 'not-given') {
    return [];
  }

  if (section.kind === 'unreadable') {
    return [{ list: 'unrepresentable', item: { what: LIMITS_WHAT, detail: section.detail } }];
  }

  const picked = pickLimitChange(section.taskRun);

  if (picked.kind === 'none') {
    return [];
  }

  if (picked.kind === 'unreadable') {
    return [{ list: 'unrepresentable', item: { what: LIMITS_WHAT, detail: picked.detail } }];
  }

  const result = await session.act('owner', 'tasks.set-limits', picked.input);

  return collectLimitItems(result, picked.meters);
}

function collectLimitItems(result: ConversionResult, meters: readonly SetMeter[]): LimitItem[] {
  if (result.kind === 'done') {
    return meters.map((meter) => ({
      list: 'applied',
      item: { what: `v1 task run limit ${meter.path}`, detail: `set to ${String(meter.value)}` },
    }));
  }

  if (result.kind === 'asked') {
    return [
      {
        list: 'pending',
        item: {
          what: LIMITS_WHAT,
          detail: `waits for the owner as question ${result.questionShortID}`,
        },
      },
    ];
  }

  return [
    {
      list: 'unrepresentable',
      item: { what: LIMITS_WHAT, detail: `${result.kind}: ${result.detail}` },
    },
  ];
}

// The zone's offset at the start of 1970, in minutes, which a minute schedule's steps count from.
function readEpochOffsetMinutes(job: PlannedJob, ownerZone: string | null): number {
  const schedule = isRecord(job.trigger) ? job.trigger['schedule'] : undefined;
  const zone = isRecord(schedule) ? schedule['zone'] : undefined;
  const timeZone = zone === 'owner' ? ownerZone : zone;

  if (typeof timeZone !== 'string') {
    return 0;
  }

  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(0))
    .find((part) => part.type === 'timeZoneName')?.value;

  const match = /GMT(?<sign>[+-])(?<hours>\d{2}):(?<minutes>\d{2})/u.exec(name ?? '');

  if (match === null) {
    return 0;
  }

  const minutes = Number(match.groups?.['hours']) * 60 + Number(match.groups?.['minutes']);

  return match.groups?.['sign'] === '-' ? -minutes : minutes;
}

interface CarriedAct {
  readonly carried: CarriedJob;
  readonly input: Record<string, unknown>;
}

// Carries the job over only for its own act, so no later act reads it.
async function writeCarriedAct(
  session: ConversionSession,
  options: V1TasksOptions,
  job: PlannedJob,
  act: CarriedAct,
): Promise<ConversionResult> {
  options.carryJob(act.carried);

  try {
    return await session.act(job.definedBy ?? 'owner', 'tasks.schedule', act.input);
  } finally {
    options.carryJob(null);
  }
}

function buildScheduleInput(job: PlannedJob, trigger: object): Record<string, unknown> {
  const hasLimits = job.limits.turns !== undefined || job.limits.dollars !== undefined;

  return {
    name: job.name,
    brief: job.brief,

    // Always named, since a job given no tools list gets every task tool.
    tools: job.tools,
    ...trigger,
    ...(hasLimits ? { limits: job.limits } : {}),
  };
}

function pickConversionOutcome(result: ConversionResult): ConversionOutcome {
  if (result.kind === 'done') {
    const value = result.value;
    const jobID = isRecord(value) && typeof value['jobID'] === 'string' ? value['jobID'] : null;

    // tasks.schedule hands back the job an earlier schedule with the same name and brief made.
    if (isRecord(value) && value['isRepeat'] === true) {
      return {
        list: 'unrepresentable',
        detail: 'another v1 schedule with the same name and brief already converted to a job',
        jobID: null,
      };
    }

    return { list: 'applied', detail: 'scheduled as a job', jobID };
  }

  if (result.kind === 'asked') {
    return {
      list: 'pending',
      detail: `waits for the owner as question ${result.questionShortID}`,
      jobID: null,
    };
  }

  return { list: 'unrepresentable', detail: `${result.kind}: ${result.detail}`, jobID: null };
}

const ISO_MINUTES = 16;

type SkipReason = Extract<MissedRuns, { readonly kind: 'skip' }>['reason'];

const SKIP_SENTENCES: Readonly<Record<SkipReason, string>> = {
  'catch-up-off': "the schedule doesn't catch up",
  'too-late': "the newest is more than half the schedule's interval late",
  'window-closed': 'the hours of the newest ended before it could run',
};

// What happened to the schedule, and for a job, the runs that fell due since v1 last handled it.
function formatOutcomeDetail(
  outcome: ConversionOutcome,
  afterMs: number,
  missed: MissedRuns | null,
  idleMinutes: number | null,
): string {
  const from = `${new Date(afterMs).toISOString().slice(0, ISO_MINUTES)}Z`;

  if (outcome.list === 'pending') {
    return `${outcome.detail}; once approved, its job counts its slots from then, so no run that fell due since v1 last handled it at ${from} runs`;
  }

  if (missed === null) {
    return outcome.detail;
  }

  const counted = `${outcome.detail}, counting from ${from}, when v1 last handled it`;

  if (missed.kind === 'none' || missed.kind === 'unscheduled') {
    return `${counted}; no run fell due since`;
  }

  const fell = `${String(missed.dueSlots)} ${missed.dueSlots === 1 ? 'run' : 'runs'} fell due since`;

  if (missed.kind === 'catch-up') {
    const quiet =
      idleMinutes === null
        ? ''
        : `, once the conversation has been quiet for ${String(idleMinutes)} minutes, unless its hours end first`;

    return `${counted}; ${fell}, and the job runs once for the newest when nixie starts${quiet}`;
  }

  return `${counted}; ${fell}, and none runs, because ${SKIP_SENTENCES[missed.reason]}`;
}

// The newest v1 task of each schedule whose job doesn't keep its ID. Its files stay in the v1
// task's own scope, which no job reaches, and are never merged into another task's.
function collectUnkeptTasks(
  jobs: readonly PlannedJob[],
  keptTaskIDs: ReadonlySet<string>,
  soleTaskIDs: ReadonlySet<string>,
): ConversionItem[] {
  return jobs.flatMap((job) => {
    if (job.taskID === null || keptTaskIDs.has(job.taskID)) {
      return [];
    }

    return [{ what: `v1 task ${job.taskID}`, detail: pickUnkeptReason(job, soleTaskIDs) }];
  });
}

function pickUnkeptReason(job: PlannedJob, soleTaskIDs: ReadonlySet<string>): string {
  const kept = `so any of its files stay under tasks/${String(job.taskID)} with no task to reach them, and its history stays in imported history`;

  if (isSpentOneShot(job)) {
    return `its one-time schedule ${job.definitionID} already ran and becomes no job, ${kept}`;
  }

  if (job.taskID !== null && !soleTaskIDs.has(job.taskID)) {
    return `more than one v1 schedule ran as it last, so no job takes its ID, ${kept}`;
  }

  return `its schedule ${job.definitionID} didn't convert to a job, ${kept}`;
}

// Each converted schedule's job is in the staged log once, as converted, and no other job is.
async function readMismatches(
  target: StagedStore,
  converted: ReadonlyMap<string, ConvertedJob>,
): Promise<readonly Mismatch[]> {
  const staged = await target.read((tx) => readStagedJobs(tx));

  return collectJobMismatches(converted, staged);
}

async function readStagedJobs(tx: ReadTransaction): Promise<StagedJob[]> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .where('kind', '=', 'tasks.scheduled')
    .select(['subject_id', 'clear'])
    .execute();

  return rows.map((row) => {
    const clear: unknown = JSON.parse(row.clear);

    return { jobID: row.subject_id, clear };
  });
}
