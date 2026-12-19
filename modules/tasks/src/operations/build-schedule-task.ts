import { collectCauseThreads } from '@heynixie/agent';
import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx, SubjectID, WriteTx } from '@heynixie/kernel';
import { parseTrigger } from '@heynixie/timers';
import type { Trigger } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CHANGES_TASKS, JOB_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { scheduleTaskInput } from '../inputs/schedule-task-input.ts';
import type { ScheduleTaskInput } from '../inputs/schedule-task-input.ts';
import { pickFollowedZone, resolveZone } from '../jobs/resolve-zone.ts';
import { toTriggerJson } from '../jobs/to-trigger-json.ts';
import { writeNextTimer } from '../jobs/write-next-timer.ts';
import { pickStartLimits } from '../limits/pick-start-limits.ts';
import { pickCheckedTrigger } from '../schedule/pick-checked-trigger.ts';
import { readLimitSettings } from '../settings/read-limit-settings.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import { toSubjectID } from '../to-subject-id.ts';
import type { CarriedJob, JobTimers, TaskTool, TasksScope } from '../types.ts';
import { pickReach } from './build-start-task.ts';
import type { StartPorts } from './build-start-task.ts';
import { pickTaskTools } from './pick-task-tools.ts';

const scheduled = z.object({
  kind: z.literal('scheduled'),
  jobID: field.id('tasks.job'),
  tools: z.array(z.string()),
  nextFireAtMs: field.time().nullable(),
  isRepeat: z.boolean(),
});

const toolNames = z.array(z.string());
const meterName = z.enum(['turns', 'dollars']);

const scheduleRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unknown-tools'), unknown: toolNames, available: toolNames }),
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
  readonly timers: JobTimers;
  readonly readZone: () => string;

  readonly readCarriedJob: () => CarriedJob | null;
  readonly grantableTools: readonly TaskTool[];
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
      'same name and brief again returns the job already scheduled. To see jobs, use tasks_jobs.',
    toolName: 'tasks_schedule',
    input: scheduleTaskInput,
    content: ['name', 'brief'],
    output: scheduled,
    refusal: scheduleRefusal,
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
        return refuse({ kind: 'unknown-tools', unknown: [...picked.unknown], available });
      }

      const nameDigest = tx.fingerprint(input.name);
      const briefDigest = tx.fingerprint(input.brief);

      const repeat = await readScheduledRepeat(tx, nameDigest, briefDigest);

      if (repeat !== null) {
        return done(repeat);
      }

      const isPriced = await ports.hasPrices(tx.wired, null);
      const settings = await readLimitSettings(tx);

      const limitCheck = pickStartLimits(input.limits, { ...settings, isPriced });

      // A job keeps a dollar limit while the model has no prices: each run waits for prices.
      if (limitCheck.kind === 'over-limit') {
        return refuse(limitCheck);
      }

      const ownerZone = ports.readZone();
      const carried = ports.readCarriedJob();
      const afterMs = Math.min(carried?.afterMs ?? tx.nowMs, tx.nowMs);

      const checked = pickCheckedTrigger(toGivenTrigger(input), {
        afterMs,
        nowMs: tx.nowMs,
        ownerZone,
      });

      if (checked.kind !== 'ok') {
        return refuse(checked.refusal);
      }

      const job = tx.newSubject(JOB_SUBJECT_TYPE);

      const task = await readJobTask(tx, carried?.taskID ?? null);

      const trigger = checked.trigger;

      const armed = await writeNextTimer(tx, ports.timers, {
        jobID: job.id,
        trigger,
        afterMs,
        zone: resolveZone(trigger, ownerZone),
        followedZone: pickFollowedZone(trigger, ownerZone),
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
          trigger: toTriggerJson(trigger),
          starterThread: collectCauseThreads(tx.action.cause)[0] ?? null,
          limits: { turns: input.limits?.turns ?? null, dollars: input.limits?.dollars ?? null },
          afterMs,
          armed: { ...armed },
          ...(input.context === undefined ? {} : { context: input.context }),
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

// A job with the same name and brief that is still scheduled, so a model that asks twice defines
// the job once.
async function readScheduledRepeat(
  tx: ReadTx<TasksScope>,
  nameDigest: string,
  briefDigest: string,
): Promise<z.infer<typeof scheduled> | null> {
  const row = await tx.db
    .selectFrom('tasks_jobs')
    .select(['job_id', 'tools', 'next_fire_at_ms'])
    .where('name_digest', '=', nameDigest)
    .where('brief_digest', '=', briefDigest)
    .where('state', '=', 'scheduled')
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  return {
    kind: 'scheduled',
    jobID: toSubjectID(row.job_id, 'tasks.job'),
    tools: [...parseToolsColumn(row.tools)],
    nextFireAtMs: row.next_fire_at_ms,
    isRepeat: true,
  };
}

// The input's checks parsed the trigger already, so this parse only gives it its type.
function toGivenTrigger(input: ScheduleTaskInput): Trigger {
  const given = input.at === undefined ? { schedule: input.schedule } : { at: input.at };
  const parsed = parseTrigger(given);

  if (parsed.kind === 'invalid') {
    throw new Error(`a checked trigger failed to parse: ${parsed.issue}`);
  }

  return parsed.input;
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
