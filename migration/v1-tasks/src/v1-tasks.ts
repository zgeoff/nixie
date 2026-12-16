import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import { buildTimerSetDraft } from '@heynixie/scheduling';
import type { Sql } from '@heynixie/storage';
import { buildJobImport } from '@heynixie/tasks';
import type {
  FeatureImporter,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { collectTaskPlan } from './collect-task-plan';
import type { PlanOptions } from './collect-task-plan';
import { pickRuleCandidate } from './pick-rule-candidate';
import type { RuleCandidateOptions } from './pick-rule-candidate';
import { readV1TaskSource } from './read-v1-task-source';
import type { PlannedJob, TaskPlan, V1TaskSource } from './types';

export interface V1TasksOptions extends PlanOptions {
  // How to read v1's rules in force as a candidate rules file, or null to refuse a source that
  // holds any.
  readonly rules: RuleCandidateOptions | null;
}

// Imports v1's armed task schedules as jobs, each on the task it ran as, and refuses v1 tasks still
// at work. It reads only the stopped source and writes only events.
export function v1Tasks(options: V1TasksOptions): FeatureImporter {
  return {
    name: 'tasks',
    tables: [
      'tasks',
      'task_runs',
      'task_messages',
      'task_waits',
      'timers',
      'task_definition_versions',
      'runtime_task_definitions',
      'rules',
      'rule_revisions',
      'rule_versions',
      'runtime_rules',
      'snapshot_rules',
      'definition_rules',
      'seeded_rules',
      'rule_fires',
    ],
    check: (source) => Promise.resolve(readRefusals(source, options)),
    run: (source, target) => Promise.resolve(runTaskImport(source, target, options)),
    verify: (source, target) => Promise.resolve(readMismatches(source, target, options)),
  };
}

// Check reads the rules against stand-in job IDs, since the jobs get their IDs only when staged.
function readRefusals(source: V1Source, options: V1TasksOptions): readonly Refusal[] {
  const plan = readPlan(source, options);

  if (plan.data === null) {
    return plan.refusals;
  }

  const placeholders = new Map(
    plan.jobs.map((job) => [job.definitionID, '00000000-0000-4000-8000-000000000000']),
  );

  return [
    ...plan.refusals,
    ...pickRuleCandidate(plan.data.rules, placeholders, options.rules).refusals,
  ];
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

function runTaskImport(source: V1Source, target: StagedStore, options: V1TasksOptions) {
  const plan = readPlan(source, options);

  const jobIDs = new Map(plan.jobs.map((job) => [job.definitionID, crypto.randomUUID()]));

  const rules =
    plan.data === null ? null : pickRuleCandidate(plan.data.rules, jobIDs, options.rules);

  const refusals = [...plan.refusals, ...(rules?.refusals ?? [])];

  if (refusals.length > 0 || rules === null) {
    throw new Error(
      `run called on a source that check refused: ${refusals.map((refusal) => refusal.code).join(', ')}`,
    );
  }

  const atMs = source.head.recordedAtMs;

  const actorIDs = {
    assistant: target.actors.assistantID,
    owner: target.actors.ownerID,
  };

  const records = plan.jobs.flatMap((job) =>
    buildJobRecords(job, {
      jobID: jobIDs.get(job.definitionID) ?? crypto.randomUUID(),
      atMs,
      actorID: job.definedBy === null ? target.actors.systemID : actorIDs[job.definedBy],
      ownerZone: options.ownerZone,
    }),
  );

  const result = target.transaction((sql, log) => importEvents(sql, log, records));

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported job event (${result.reason}): ${result.detail}`,
    );
  }

  options.rules?.keep(rules.candidate);

  return {
    counts: {
      'tasks.jobs': plan.jobs.length,
      'tasks.jobsOnTheirTask': plan.jobs.filter((job) => job.taskID !== null).length,
      'tasks.rulesCarried': rules.candidate.carried.length,
      'tasks.rulesLeftOut': rules.candidate.leftOut.length,
    },
    excluded: [...plan.excluded, ...rules.excluded],
  };
}

interface RecordFacts {
  readonly jobID: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly ownerZone: string | null;
}

function buildJobRecords(job: PlannedJob, facts: RecordFacts): ImportRecord[] {
  const jobID = facts.jobID;

  const built = buildJobImport({
    jobID,
    taskID: job.taskID ?? crypto.randomUUID(),
    name: job.name,
    brief: job.brief,
    tools: job.tools,
    trigger: job.trigger,
    afterMs: job.afterMs,
    ownerZone: facts.ownerZone,
  });

  if (built.kind === 'invalid') {
    throw new Error(
      `the job of ${job.definitionID} passed check and no longer builds: ${built.issue}`,
    );
  }

  const scheduled: ImportRecord = {
    eventID: crypto.randomUUID(),
    atMs: facts.atMs,
    actorID: facts.actorID,
    kind: built.scheduled.kind,
    subject: built.scheduled.subject,
    open: built.scheduled.open,
    content: { kind: 'present', payload: built.scheduled.payload },
  };

  if (built.timer === null) {
    return [scheduled];
  }

  const draft = buildTimerSetDraft(built.timer);

  return [
    scheduled,
    {
      eventID: crypto.randomUUID(),
      atMs: facts.atMs,
      actorID: facts.actorID,
      kind: draft.kind,
      subject: draft.subject,
      content: { kind: 'present', payload: draft.payload },
    },
  ];
}

// Each planned job is one scheduled job row on the task the plan names, with its timer armed in
// scheduling, and no other job was staged.
function readMismatches(
  source: V1Source,
  target: StagedStore,
  options: V1TasksOptions,
): Mismatch[] {
  const plan = readPlan(source, options);
  const staged = target.transaction((sql: Sql) => readStagedJobs(sql));
  const mismatches: Mismatch[] = [];

  if (staged.jobs.length !== plan.jobs.length) {
    mismatches.push({
      what: 'tasks.jobs',
      detail: `the plan has ${String(plan.jobs.length)} jobs, and the staged store ${String(staged.jobs.length)}`,
    });
  }

  for (const job of plan.jobs) {
    if (job.taskID !== null && !staged.jobs.some((row) => row.taskID === job.taskID)) {
      mismatches.push({
        what: 'tasks.jobs',
        detail: `no staged job runs on the v1 task of ${job.definitionID}`,
      });
    }
  }

  for (const row of staged.jobs) {
    if (row.armedKey !== null && !staged.timerKeys.has(row.armedKey)) {
      mismatches.push({
        what: 'scheduling.timers',
        detail: `the job on task ${row.taskID} names a timer scheduling does not hold`,
      });
    }
  }

  return mismatches;
}

interface StagedJob {
  readonly taskID: string;
  readonly state: string;
  readonly armedKey: string | null;
}

function readStagedJobs(sql: Sql): {
  readonly jobs: readonly StagedJob[];
  readonly timerKeys: ReadonlySet<string>;
} {
  const jobs = sql.all('SELECT task_id, state, armed_key FROM tasks_jobs').map((row) => {
    const taskID = row['task_id'];
    const state = row['state'];
    const armedKey = row['armed_key'];

    if (
      typeof taskID !== 'string' ||
      typeof state !== 'string' ||
      (armedKey !== null && typeof armedKey !== 'string')
    ) {
      throw new TypeError('tasks_jobs holds a row of an unexpected shape');
    }

    return { taskID, state, armedKey };
  });

  const timerKeys = new Set(
    sql
      .all("SELECT key FROM scheduling_timers WHERE topic = 'tasks'")
      .flatMap((row) => (typeof row['key'] === 'string' ? [row['key']] : [])),
  );

  return { jobs, timerKeys };
}
