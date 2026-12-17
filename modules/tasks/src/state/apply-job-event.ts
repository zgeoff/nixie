import type { EventEnvelope } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import type { ArmedTimer, TasksTables } from '../types.ts';
import type { TaskEvent } from './parse-task-event.ts';

export type JobEvent = Extract<
  TaskEvent,
  {
    readonly kind:
      | 'tasks.scheduled'
      | 'tasks.fired'
      | 'tasks.skipped'
      | 'tasks.queued'
      | 'tasks.waited'
      | 'tasks.rearmed'
      | 'tasks.unscheduled';
  }
>;

type TasksDb = Transaction<TasksTables>;

// Reads only the event and its own tables. A timer event of a job that is no longer scheduled
// changes nothing, so a late fire never revives a job the owner took off. A queued slot always runs
// when its run ends, so the fire that opens that run applies to a spent job too.
export async function applyJobEvent(
  db: TasksDb,
  event: EventEnvelope,
  job: JobEvent,
): Promise<void> {
  const jobID = event.subject.id;

  await match(job)
    .with({ kind: 'tasks.scheduled' }, async (scheduled) => {
      const clear = scheduled.clear;

      await db
        .insertInto('tasks_jobs')
        .values({
          job_id: jobID,
          scheduled_event_id: event.eventID,
          name_digest: clear.nameDigest,
          brief_digest: clear.briefDigest,
          tools: JSON.stringify(clear.tools),
          trigger: JSON.stringify(clear.trigger),
          state: pickArmedState(clear.armed),
          after_ms: clear.afterMs,
          next_fire_at_ms: clear.armed.dueAtMs,
          armed_key: clear.armed.key,
          armed_zone: clear.armed.zone ?? null,
          fires: 0,
          skips: 0,
          task_id: clear.taskID,
          queued_slot_ms: null,
          limit_turns: clear.limits.turns,
          limit_dollars: clear.limits.dollars,
          created_at_ms: event.atMs,
        })
        .execute();

      await db
        .insertInto('tasks_items')
        .values({
          task_id: clear.taskID,
          job_id: jobID,
          started_event_id: event.eventID,
          name_digest: clear.nameDigest,
          brief_digest: clear.briefDigest,
          state: 'idle',
          tools: JSON.stringify(clear.tools),
          reach: JSON.stringify(clear.reach),
          run_event_id: event.eventID,
          run_id: null,
          run_at_ms: event.atMs,
          reply_event_id: null,
          reply_seq: null,
          created_at_ms: event.atMs,
          ended_at_ms: null,
          cleaned: 0,
          hop: 0,
          read_message_id: null,
          starter_thread: clear.starterThread,
          limit_turns: clear.limits.turns,
          limit_dollars: clear.limits.dollars,
          used_turns: 0,
          used_dollars: 0,
          limit_meter: null,
        })
        .execute();
    })
    .with({ kind: 'tasks.fired' }, async (fired) => {
      const armed = fired.clear.armed;

      await db
        .updateTable('tasks_jobs')
        .set({
          state: sql`CASE WHEN state = 'scheduled' THEN ${pickArmedState(armed)} ELSE state END`,
          after_ms: sql`MAX(after_ms, ${fired.clear.slotMs})`,
          next_fire_at_ms: sql`CASE WHEN state = 'scheduled' THEN ${armed.dueAtMs} ELSE NULL END`,
          armed_key: sql`CASE WHEN state = 'scheduled' THEN ${armed.key} ELSE NULL END`,
          armed_zone: sql`CASE WHEN state = 'scheduled' THEN ${armed.zone ?? null} ELSE NULL END`,
          fires: (eb) => eb('fires', '+', 1),
          queued_slot_ms: null,
        })
        .where('job_id', '=', jobID)
        .execute();

      const limits = fired.clear.limits;

      // Each run starts with the limits picked when it fired, and nothing used. A fire recorded
      // before fires carried limits takes the job's own.
      await db
        .updateTable('tasks_items')
        .set({
          state: 'running',
          run_event_id: event.eventID,
          run_id: null,
          run_at_ms: event.atMs,
          reply_event_id: null,
          reply_seq: null,
          ended_at_ms: null,
          hop: 0,
          read_message_id: null,
          used_turns: 0,
          used_dollars: 0,
          limit_meter: null,
          limit_turns:
            limits === undefined
              ? (eb) =>
                  eb.selectFrom('tasks_jobs').select('limit_turns').where('job_id', '=', jobID)
              : limits.turns,
          limit_dollars:
            limits === undefined
              ? (eb) =>
                  eb.selectFrom('tasks_jobs').select('limit_dollars').where('job_id', '=', jobID)
              : limits.dollars,
        })
        .where('task_id', '=', fired.clear.taskID)
        .where('job_id', '=', jobID)
        .where('state', '=', 'idle')
        .execute();

      // The messages that waited for this run join it. A fire starts the hop count again.
      await db
        .updateTable('tasks_messages')
        .set({ run_event_id: event.eventID, state: 'sent' })
        .where('to_task', '=', fired.clear.taskID)
        .where('state', '=', 'next-run')
        .execute();
    })
    .with({ kind: 'tasks.skipped' }, async (skipped) => {
      const armed = skipped.clear.armed;

      // A queued slot judged again at its run's end, or a slot a zone move lost, leaves the timer as
      // it was.
      if (skipped.clear.queued === true || skipped.clear.reason === 'not-a-slot') {
        await db
          .updateTable('tasks_jobs')
          .set({ queued_slot_ms: null, skips: (eb) => eb('skips', '+', 1) })
          .where('job_id', '=', jobID)
          .execute();

        return;
      }

      await db
        .updateTable('tasks_jobs')
        .set({
          state: pickArmedState(armed),
          after_ms: skipped.clear.slotMs,
          next_fire_at_ms: armed.dueAtMs,
          armed_key: armed.key,
          armed_zone: armed.zone ?? null,
          skips: (eb) => eb('skips', '+', 1),
        })
        .where('job_id', '=', jobID)
        .where('state', '=', 'scheduled')
        .execute();
    })
    .with({ kind: 'tasks.queued' }, async (queued) => {
      const armed = queued.clear.armed;

      // A newer slot replaces one that still waits, which counts as skipped.
      await db
        .updateTable('tasks_jobs')
        .set({
          state: pickArmedState(armed),
          after_ms: queued.clear.slotMs,
          next_fire_at_ms: armed.dueAtMs,
          armed_key: armed.key,
          armed_zone: armed.zone ?? null,
          skips: sql`skips + (queued_slot_ms IS NOT NULL)`,
          queued_slot_ms: queued.clear.slotMs,
        })
        .where('job_id', '=', jobID)
        .where('state', '=', 'scheduled')
        .execute();
    })
    .with({ kind: 'tasks.waited' }, async (waited) => {
      const clear = waited.clear;

      // A queued slot that waits is due again, so the job's slots count from just before it.
      const queued =
        clear.queued === true ? { after_ms: clear.slotMs - 1, queued_slot_ms: null } : {};

      await db
        .updateTable('tasks_jobs')
        .set({
          state: 'scheduled',
          next_fire_at_ms: clear.armed.dueAtMs,
          armed_key: clear.armed.key,
          armed_zone: null,
          ...queued,
        })
        .where('job_id', '=', jobID)
        .where('state', 'in', ['scheduled', 'spent'])
        .execute();
    })
    .with({ kind: 'tasks.rearmed' }, async (rearmed) => {
      const armed = rearmed.clear.armed;

      await db
        .updateTable('tasks_jobs')
        .set({
          state: pickArmedState(armed),
          next_fire_at_ms: armed.dueAtMs,
          armed_key: armed.key,
          armed_zone: armed.zone ?? null,
        })
        .where('job_id', '=', jobID)
        .where('state', '=', 'scheduled')
        .execute();
    })
    .with({ kind: 'tasks.unscheduled' }, async () => {
      await db
        .updateTable('tasks_jobs')
        .set({
          state: 'unscheduled',
          next_fire_at_ms: null,
          armed_key: null,
          armed_zone: null,
          queued_slot_ms: null,
        })
        .where('job_id', '=', jobID)
        .where('state', '=', 'scheduled')
        .execute();
    })
    .exhaustive();
}

function pickArmedState(armed: ArmedTimer): 'scheduled' | 'spent' {
  return armed.key === null ? 'spent' : 'scheduled';
}
