import { collectCauseThreads } from '@heynixie/agent';
import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx, SubjectID, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CHANGES_TASKS, JOB_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { scheduleTaskInput } from '../inputs/schedule-task-input.ts';
import type { ScheduleTaskInput } from '../inputs/schedule-task-input.ts';
import { pickFollowedZone, resolveZone } from '../jobs/resolve-zone.ts';
import { toTimingJSON } from '../jobs/to-timing-json.ts';
import { writeNextTimer } from '../jobs/write-next-timer.ts';
import { pickStartLimits } from '../limits/pick-start-limits.ts';
import { parseJobTiming } from '../schedule/parse-job-timing.ts';
import { pickCheckedTiming } from '../schedule/pick-checked-timing.ts';
import type { CheckedTiming } from '../schedule/pick-checked-timing.ts';
import { pickRepeatSentence } from '../schedule/pick-repeat-sentence.ts';
import type { ScheduledJob } from '../schedule/pick-repeat-sentence.ts';
import { readLimitSettings } from '../settings/read-limit-settings.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import { parseTriggerColumn } from '../state/parse-trigger-column.ts';
import { toSubjectID } from '../to-subject-id.ts';
import type { CarriedJob, JobTiming, PolledTaskTool, TasksScope, Timers } from '../types.ts';
import { pickReach } from './build-start-task.ts';
import type { StartPorts } from './build-start-task.ts';
import { pickTaskTools } from './pick-task-tools.ts';
import { refuseUnknownTools, unknownToolsRefusal } from './refuse-unknown-tools.ts';

const scheduled = z.object({
  kind: z.literal('scheduled'),
  jobID: field.id('tasks.job'),
  tools: z.array(z.string()),
  nextFireAtMs: field.time().nullable(),
  isRepeat: z.boolean(),

  // Set when a call asks again for a job it would change, which keeps the job as it was.
  sentence: z.string().optional(),
});

const meterName = z.enum(['turns', 'dollars']);

const scheduleRefusal = z.discriminatedUnion('kind', [
  unknownToolsRefusal,
  z.object({ kind: z.literal('in-the-past'), nowMs: field.time() }),
  z.object({
    kind: z.literal('refused'),
    code: z.string(),
    path: z.string(),
    sentence: z.string(),
  }),
  z.object({ kind: z.literal('over-limit'), limit: meterName, max: z.number() }),
  z.object({ kind: z.literal('unpriced') }),
]);

type ScheduleRefusal = z.infer<typeof scheduleRefusal>;

export interface SchedulePorts extends Omit<StartPorts, 'hopLimit' | 'readLastOwnerMessageAtMs'> {
  readonly timers: Timers;
  readonly readZone: () => string;

  readonly readCarriedJob: () => CarriedJob | null;
  readonly grantableTools: readonly PolledTaskTool[];
}

// Defines a job: a task's name, brief and tools, and when it runs. The owner's rules judge the
// job's tools here, once, against the job's own subject; each run names the job and a run of its
// own in its cause, so a rule that allowed the job allows its runs and no other job's.
export function buildScheduleTask(
  ports: SchedulePorts,
): Operation<TasksScope, ScheduleTaskInput, z.infer<typeof scheduled>, ScheduleRefusal> {
  const available = ports.taskTools.map((tool) => tool.name);
  const grantable = ports.grantableTools.map((tool) => tool.name);

  return {
    description:
      'Schedules a task to start later, once or on a repeat, and returns its job ID and the ' +
      'time of its first run. Each run starts a task from the same name, brief and tools, and ' +
      'its report comes back to you as tasks_start reports do. A run that comes while the last ' +
      'run still works is skipped. Set at for one time, or schedule to repeat. Scheduling the ' +
      'same name and brief again returns the job already scheduled, unchanged. When the call ' +
      'asks for another time, schedule, tools or limits, the result adds a sentence that names ' +
      'them; to change a job, unschedule it with tasks_unschedule, then schedule it again. To ' +
      'see jobs, use tasks_jobs.',
    toolName: 'tasks_schedule',
    input: scheduleTaskInput,
    content: ['name', 'brief'],
    output: scheduled,
    refusal: scheduleRefusal,
    check: (input) => {
      const picked = pickTaskTools(input.tools ?? available, grantable);

      return picked.kind === 'unknown-tools'
        ? refuseUnknownTools(picked.unknown, available)
        : undefined;
    },
    impact: () => CHANGES_TASKS,
    describe: (input) => ({
      sentence: 'Schedule a task',
      fields: [
        { label: 'Name', value: input.name, edit: { path: ['name'], kind: 'text' } },
        { label: 'Brief', value: input.brief, edit: { path: ['brief'], kind: 'text' } },
        { label: 'Tools', value: (input.tools ?? available).join(', ') },
        input.at === undefined
          ? { label: 'Repeat', value: JSON.stringify(input.schedule) }
          : { label: 'At', value: input.at },
      ],
    }),
    apply: async (tx, input) => {
      const picked = pickTaskTools(input.tools ?? available, grantable);

      if (picked.kind === 'unknown-tools') {
        return refuseUnknownTools(picked.unknown, available);
      }

      const nameDigest = tx.fingerprint(input.name);
      const briefDigest = tx.fingerprint(input.brief);
      const ownerZone = ports.readZone();
      const carried = ports.readCarriedJob();
      const afterMs = Math.min(carried?.afterMs ?? tx.nowMs, tx.nowMs);

      const repeat = await readScheduledRepeat(tx, nameDigest, briefDigest);

      const checked = pickCheckedTiming(toGivenTiming(input), {
        afterMs,
        nowMs: tx.nowMs,
        ownerZone,
      });

      if (repeat !== null) {
        return done(pickRepeatResult(repeat, input, checked, picked.tools));
      }

      const isPriced = await ports.hasPrices(tx.wired);
      const settings = await readLimitSettings(tx);

      const limitCheck = pickStartLimits(input.limits, { ...settings, isPriced });

      // A job keeps a dollar limit while the model has no prices: each run waits for prices.
      if (limitCheck.kind === 'over-limit') {
        return refuse(limitCheck);
      }

      if (checked.kind !== 'ok') {
        return refuse(checked.refusal);
      }

      const job = tx.newSubject(JOB_SUBJECT_TYPE);

      const task = await readJobTask(tx, carried?.taskID ?? null);

      const timing = checked.timing;

      const armed = await writeNextTimer(tx, ports.timers, {
        jobID: job.id,
        timing,
        afterMs,
        zone: resolveZone(timing, ownerZone),
        followedZone: pickFollowedZone(timing, ownerZone),
      });

      await tx.append({
        kind: 'tasks.scheduled',
        subject: job,
        clear: {
          taskID: task.id,
          nameDigest,
          briefDigest,
          tools: [...picked.tools],
          reach: pickReach(ports.grantableTools, picked.tools),
          trigger: toTimingJSON(timing),
          starterThread: collectCauseThreads(tx.action.cause)[0] ?? null,
          limits: { turns: input.limits?.turns ?? null, dollars: input.limits?.dollars ?? null },
          afterMs,
          armed: { ...armed },
        },
        payload: { name: input.name, brief: input.brief },
      });

      return done({
        kind: 'scheduled',
        jobID: job.id,
        tools: [...picked.tools],
        nextFireAtMs: armed.dueAtMs,
        isRepeat: false,
      } as const);
    },
  };
}

interface ScheduledRepeat extends ScheduledJob {
  readonly jobID: SubjectID<'tasks.job'>;
}

// A job with the same name and brief that is still scheduled, so a model that asks twice defines
// the job once.
async function readScheduledRepeat(
  tx: ReadTx<TasksScope>,
  nameDigest: string,
  briefDigest: string,
): Promise<ScheduledRepeat | null> {
  const row = await tx.db
    .selectFrom('tasks_jobs')
    .select(['job_id', 'tools', 'trigger', 'limit_turns', 'limit_dollars', 'next_fire_at_ms'])
    .where('name_digest', '=', nameDigest)
    .where('brief_digest', '=', briefDigest)
    .where('state', '=', 'scheduled')
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  return {
    jobID: toSubjectID(row.job_id, 'tasks.job'),
    timing: parseTriggerColumn(row.trigger),
    tools: parseToolsColumn(row.tools),
    limits: { turns: row.limit_turns, dollars: row.limit_dollars },
    nextFireAtMs: row.next_fire_at_ms,
  };
}

// The input's checks parsed the timing already, so this parse only gives it its type.
function toGivenTiming(input: ScheduleTaskInput): JobTiming {
  const given = input.at === undefined ? { schedule: input.schedule } : { at: input.at };
  const parsed = parseJobTiming(given);

  if (parsed.kind === 'invalid') {
    throw new Error(`a checked timing failed to parse: ${parsed.issue}`);
  }

  return parsed.input;
}

// The job already scheduled, unchanged, with a sentence when the call asks for a different one.
// A timing the check refused still differs from the job's.
function pickRepeatResult(
  repeat: ScheduledRepeat,
  input: ScheduleTaskInput,
  checked: CheckedTiming,
  tools: readonly string[],
): z.infer<typeof scheduled> {
  const given = toGivenTiming(input);

  const sentence = pickRepeatSentence(repeat, {
    timing: checked.kind === 'ok' ? checked.timing : given,
    isStartGiven: 'schedule' in given && given.schedule.repeat.starts !== undefined,
    tools,
    limits: { turns: input.limits?.turns ?? null, dollars: input.limits?.dollars ?? null },
  });

  return {
    kind: 'scheduled',
    jobID: repeat.jobID,
    tools: [...repeat.tools],
    nextFireAtMs: repeat.nextFireAtMs,
    isRepeat: true,
    ...(sentence === null ? {} : { sentence }),
  };
}

// The job's own new task, or the task an import carries over, which no task may hold yet: a task
// already there would merge two tasks' scopes.
async function readJobTask(
  tx: WriteTx<TasksScope>,
  carriedID: string | null,
): Promise<{ readonly type: 'tasks.task'; readonly id: SubjectID<'tasks.task'> }> {
  if (carriedID === null) {
    return tx.newSubject(TASK_SUBJECT_TYPE);
  }

  const held = await tx.db
    .selectFrom('tasks_items')
    .select('task_id')
    .where('task_id', '=', carriedID)
    .executeTakeFirst();

  invariant(held === undefined, `the carried task ID ${carriedID} is held by a task already`);

  return { type: TASK_SUBJECT_TYPE, id: toSubjectID(carriedID, TASK_SUBJECT_TYPE) };
}
