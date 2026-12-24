import type {
  ConversionItem,
  ConversionReport,
  ConversionResult,
  ConversionSession,
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  TableAccount,
  V1Source,
} from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { collectTaskMismatches } from './check/collect-task-mismatches';
import type { ConvertedTask } from './check/collect-task-mismatches';
import { readStagedTasks } from './check/read-staged-tasks';
import { collectTaskPlan } from './collect-task-plan';
import type { PlanOptions } from './collect-task-plan';
import { formatHeldDetail } from './format-held-detail';
import { pickLimitChange } from './pick-limit-change';
import type { SetMeter } from './pick-limit-change';
import { pickTextRangeIssue } from './pick-text-range-issue';
import { readV1TaskRunSection } from './read-v1-task-run-section';
import { readV1TaskSource } from './read-v1-task-source';
import { pickMissedTimes } from './schedule/pick-missed-times';
import type { MissedTimes } from './schedule/pick-missed-times';
import { pickWaitInput } from './schedule/pick-wait-input';
import type { TaskWait } from './schedule/pick-wait-input';
import { readEpochOffsetMinutes } from './schedule/read-epoch-offset-minutes';
import type { ConversionOutcome, Excluded, PlannedTask, TaskPlan, V1TaskSource } from './types';
import { writeTaskHeld } from './write-task-held';

export interface CarriedTask {
  readonly afterMs: number;

  // null for a task that gets an ID of its own.
  readonly taskID: string | null;
}

export interface V1TasksOptions extends PlanOptions {
  // Called once in the conversion window with the v2 task ID of each converted v1 task schedule, by its
  // v1 definition ID, so the rules importer can name the tasks. A schedule that did not convert has
  // no entry.
  readonly onTasks: (taskIDs: ReadonlyMap<string, string>) => void;

  // Called with what the task that the conversion creates next carries over, just before it acts, and
  // with null just after. The conversion build reads it, so the task counts its times from the time v1
  // last handled the schedule and keeps the ID of the newest v1 task it ran as.
  readonly carryTask: (task: CarriedTask | null) => void;

  // Now, to count the times that came due since v1 last handled each schedule.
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

// Converts v1's armed task schedules into tasks through tasks.create, as whoever defined each one, and
// refuses v1 tasks still at work. A task carries on from v1's watermark with its newest v1 task's ID,
// and v1's runs of it stay in imported history.
export function v1Tasks(options: V1TasksOptions): FeatureImporter {
  const converted = new Map<string, ConvertedTask>();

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
      tasks: [],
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

// The tasks importer writes no state of its own: its tasks come in through the conversion window.
function readImportReport(source: V1Source, options: V1TasksOptions): ImportReport {
  const plan = readPlan(source, options);

  if (plan.refusals.length > 0) {
    throw new Error(
      `run called on a source that check refused: ${plan.refusals.map((refusal) => refusal.code).join(', ')}`,
    );
  }

  const spent = plan.tasks.filter((task) => isSpentOneShot(task)).length;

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
    counts: { 'tasks.planned': plan.tasks.length - spent },
    accounted: collectRunAccounts(excluded),
    excluded,
  };
}

// A one-time schedule whose time v1 already handled has nothing left to run.
function isSpentOneShot(task: PlannedTask): boolean {
  const at = isRecord(task.trigger) ? task.trigger['at'] : undefined;

  return typeof at === 'string' && task.afterMs >= Date.parse(at);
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

const HELD = { kind: 'held' } as const;

// The card for a task that has to arrive paused, which the import declined for the owner.
const DECLINED: ConversionOutcome = {
  list: 'unrepresentable',
  detail:
    'one of your rules asks before it is created, and a task made from that card would not arrive paused, so the import declined the card. Create the task again in v2',
  taskID: null,
};

const NO_WAIT = { kind: 'input', input: null } as const;

async function runConversion(
  source: V1Source,
  session: ConversionSession,
  options: V1TasksOptions,
  converted: Map<string, ConvertedTask>,
): Promise<ConversionReport> {
  const plan = readPlan(source, options);

  const lists: Record<ConversionOutcome['list'], ConversionItem[]> = {
    applied: [],
    pending: [],
    unrepresentable: [],
  };

  const counts = { applied: 0, pending: 0, unrepresentable: 0 };

  const taskIDs = new Map<string, string>();
  const keptTaskIDs = new Set<string>();
  const names = new Set<string>();

  const refusals: Refusal[] = [];
  const soleTaskIDs = collectSoleTaskIDs(plan.tasks);
  const userZone = options.ownerZone ?? 'UTC';

  for (const limit of await writeLimitChange(session, options.v1ConfigFile)) {
    lists[limit.list].push(limit.item);
  }

  for (const task of plan.tasks.filter((planned) => !isSpentOneShot(planned))) {
    const what =
      task.trigger === null
        ? `v1 task ${task.definitionID}, which a message starts`
        : `v1 task schedule ${task.definitionID}`;

    const picked =
      task.trigger === null
        ? NO_WAIT
        : pickWaitInput(task.trigger, {
            userZone,
            epochOffsetMinutes: readEpochOffsetMinutes(task.trigger, options.ownerZone),
          });

    const issue =
      picked.kind === 'unrepresentable'
        ? picked.reason
        : (pickTextRangeIssue(task) ?? pickNameIssue(task, names));

    if (picked.kind === 'unrepresentable' || issue !== null) {
      lists.unrepresentable.push({ what, detail: issue ?? '' });

      if (task.trigger !== null) {
        counts.unrepresentable += 1;
      }

      continue;
    }

    const wait = picked.input;

    const v1TaskID =
      task.v1TaskID !== null && soleTaskIDs.has(task.v1TaskID) ? task.v1TaskID : null;

    const result = await writeCarriedAct(session, options, task, {
      carried: { afterMs: task.afterMs, taskID: v1TaskID },
      input: buildCreateInput(task, wait),
    });

    const isHeld = task.lostHolds.length > 0;
    const held = isHeld ? await writeTaskHeld(session, result) : HELD;

    if (held.kind === 'loose') {
      refusals.push({
        code: 'task-not-paused',
        detail: `${what} could do more in v2 than v1 let it, and the import couldn't pause it: ${held.detail}. Take ${task.lostHolds.join(' and ')} out of its definition in v1, or withdraw it, stop v1, and import again.`,
      });
    }

    const outcome = isHeld && result.kind === 'asked' ? DECLINED : pickConversionOutcome(result);

    if (outcome.list !== 'unrepresentable') {
      names.add(task.name.trim());
    }

    if (outcome.taskID !== null) {
      taskIDs.set(task.definitionID, outcome.taskID);

      if (v1TaskID !== null) {
        keptTaskIDs.add(v1TaskID);
      }

      converted.set(outcome.taskID, {
        definitionID: task.definitionID,
        actions: collectActions(task, wait),
        isOngoing: task.isOngoing,
        context: task.context,
        caps: task.caps,
        report: task.report,
        hasOwnNotes: task.hasOwnNotes,
        wait,
        afterMs: task.afterMs,
        v1TaskID,
      });
    }

    const detail = isHeld
      ? formatHeldDetail(outcome, task, options.readNowMs())
      : formatOutcomeDetail(outcome, {
          wait,
          afterMs: task.afterMs,
          nowMs: options.readNowMs(),
          userZone,
        });

    lists[outcome.list].push({ what, detail: `${detail}${formatDropped(outcome, task)}` });

    if (task.trigger !== null) {
      counts[outcome.list] += 1;
    }
  }

  options.onTasks(taskIDs);
  lists.unrepresentable.push(...collectUnkeptTasks(plan.tasks, keptTaskIDs, soleTaskIDs));

  return {
    ...lists,
    ...(refusals.length === 0 ? {} : { refusals }),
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

// The v1 tasks that exactly one schedule ran as last, so one task can keep each one's ID.
function collectSoleTaskIDs(tasks: readonly PlannedTask[]): Set<string> {
  const taskIDs = tasks.flatMap((task) => (task.v1TaskID === null ? [] : [task.v1TaskID]));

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

// v1 named no definition apart from another, and v2 refuses a name that an open task has. A second
// create with the same brief would move the first task to the second's times.
function pickNameIssue(task: PlannedTask, names: ReadonlySet<string>): string | null {
  return names.has(task.name.trim())
    ? 'another v1 schedule with the same name already became a task; create this one again under another name'
    : null;
}

interface CarriedAct {
  readonly carried: CarriedTask;
  readonly input: Record<string, unknown>;
}

// Carries the task over only for its own act, so no later act reads it.
async function writeCarriedAct(
  session: ConversionSession,
  options: V1TasksOptions,
  task: PlannedTask,
  act: CarriedAct,
): Promise<ConversionResult> {
  options.carryTask(act.carried);

  try {
    return await session.act(task.definedBy ?? 'owner', 'tasks.create', act.input);
  } finally {
    options.carryTask(null);
  }
}

function buildCreateInput(task: PlannedTask, wait: TaskWait | null): Record<string, unknown> {
  const uses = Object.fromEntries(task.caps.map((cap) => [cap.tool, cap.most]));
  const limits = { ...task.limits, ...(task.caps.length === 0 ? {} : { uses }) };
  const hasWholeContext = task.context.persona && task.context.memory;

  const context = {
    ...(task.context.persona ? {} : { persona: false }),
    ...(task.context.memory ? {} : { memory: false }),
  };

  return {
    name: task.name,
    brief: task.brief,

    actions: collectActions(task, wait),
    ...(wait === null ? {} : { when: wait }),
    report: task.report,
    ...(task.hasOwnNotes ? { ownNotes: true } : {}),
    ...(task.isOngoing ? { ongoing: true } : {}),
    ...(hasWholeContext ? {} : { context }),
    ...(Object.keys(limits).length === 0 ? {} : { limits }),
  };
}

// Always named, since a task given no list gets every tool that a task may use. A named list says what
// the task may wait for too, past the times that every task may.
function collectActions(task: PlannedTask, wait: TaskWait | null): readonly string[] {
  return wait?.on === 'conversation.quiet' ? [...task.tools, wait.on] : task.tools;
}

function pickConversionOutcome(result: ConversionResult): ConversionOutcome {
  if (result.kind === 'done') {
    const value = result.value;
    const taskID = isRecord(value) && typeof value['taskID'] === 'string' ? value['taskID'] : null;

    return { list: 'applied', detail: 'created as a task', taskID };
  }

  if (result.kind === 'asked') {
    return {
      list: 'pending',
      detail: `waits for the owner as question ${result.questionShortID}`,
      taskID: null,
    };
  }

  return { list: 'unrepresentable', detail: `${result.kind}: ${result.detail}`, taskID: null };
}

const ISO_MINUTES = 16;

type SkipReason = Extract<MissedTimes, { readonly kind: 'skip' }>['reason'];

const SKIP_SENTENCES: Readonly<Record<SkipReason, string>> = {
  'catch-up-off': "the schedule doesn't catch up",
  'outside-hours': 'its hours are over',
  'too-late': 'the newest is more than half its interval late',
};

interface OutcomeFacts {
  readonly wait: TaskWait | null;
  readonly afterMs: number;
  readonly nowMs: number;
  readonly userZone: string;
}

// What happened to the schedule, and for a task, the times that came due since v1 last handled it.
function formatOutcomeDetail(outcome: ConversionOutcome, facts: OutcomeFacts): string {
  if (facts.wait === null) {
    return outcome.taskID === null
      ? outcome.detail
      : `${outcome.detail}, which rests until you write to it`;
  }

  const from = `${new Date(facts.afterMs).toISOString().slice(0, ISO_MINUTES)}Z`;

  if (outcome.list === 'pending') {
    return `${outcome.detail}; once approved, its task counts its times from then, so no run that fell due since v1 last handled it at ${from} runs`;
  }

  if (outcome.taskID === null) {
    return outcome.detail;
  }

  const counted = `${outcome.detail}, counting from ${from}, when v1 last handled it`;

  if (facts.wait.on === 'conversation.quiet') {
    return `${counted}; it runs once the conversation has been quiet for ${String(facts.wait.match.quietMinutes)} minutes between ${facts.wait.match.from} and ${facts.wait.match.to}`;
  }

  const missed = pickMissedTimes({ ...facts, wait: facts.wait });

  if (missed.kind === 'none') {
    return `${counted}; no run fell due since`;
  }

  const fell = `${String(missed.dueCount)} ${missed.dueCount === 1 ? 'run' : 'runs'} fell due since`;

  return missed.kind === 'catch-up'
    ? `${counted}; ${fell}, and the task runs once for the newest when nixie starts`
    : `${counted}; ${fell}, and none runs, because ${SKIP_SENTENCES[missed.reason]}`;
}

// What the task goes without, for a schedule that became one or may once the owner approves it.
function formatDropped(outcome: ConversionOutcome, task: PlannedTask): string {
  return outcome.list === 'unrepresentable' || task.dropped.length === 0
    ? ''
    : `. Its v1 definition set what v2 leaves out: ${task.dropped.join('; ')}`;
}

// The newest v1 task of each schedule whose task doesn't keep its ID. Its files stay in the v1 task's
// own scope, which no task reaches, and are never merged into another task's.
function collectUnkeptTasks(
  tasks: readonly PlannedTask[],
  keptTaskIDs: ReadonlySet<string>,
  soleTaskIDs: ReadonlySet<string>,
): ConversionItem[] {
  return tasks.flatMap((task) => {
    if (task.v1TaskID === null || keptTaskIDs.has(task.v1TaskID)) {
      return [];
    }

    return [
      {
        what: `v1 task ${task.v1TaskID}`,
        detail: pickUnkeptReason(task, task.v1TaskID, soleTaskIDs),
      },
    ];
  });
}

function pickUnkeptReason(
  task: PlannedTask,
  v1TaskID: string,
  soleTaskIDs: ReadonlySet<string>,
): string {
  const kept = `so any of its files stay under tasks/${v1TaskID} with no task to reach them, and its history stays in imported history`;

  if (isSpentOneShot(task)) {
    return `its one-time schedule ${task.definitionID} already ran and becomes no task, ${kept}`;
  }

  if (!soleTaskIDs.has(v1TaskID)) {
    return `more than one v1 schedule ran as it last, so no task takes its ID, ${kept}`;
  }

  return `its schedule ${task.definitionID} didn't convert to a task, ${kept}`;
}

// Each converted schedule's task is in the staged log once, as converted, and no other task is.
async function readMismatches(
  target: StagedStore,
  converted: ReadonlyMap<string, ConvertedTask>,
): Promise<readonly Mismatch[]> {
  const staged = await target.read((tx, log) => readStagedTasks(tx, log));

  return collectTaskMismatches(converted, staged);
}
