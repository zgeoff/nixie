import type { ProjectedEvent, Sql } from '@heynixie/core';
import { match } from 'ts-pattern';
import type { ArmedTimer, TaskEvent } from '../types.ts';

export type JobEvent = Extract<
  TaskEvent,
  {
    readonly kind:
      | 'tasks.scheduled'
      | 'tasks.fired'
      | 'tasks.skipped'
      | 'tasks.queued'
      | 'tasks.waited'
      | 'tasks.unscheduled';
  }
>;

// Reads only the event and its own tables. A timer event of a job that is no longer scheduled
// changes nothing, so a late fire never revives a job the owner took off. A queued slot always runs
// when its run ends, so the fire that opens that run applies to a spent job too.
export function applyJobEvent(sql: Sql, event: ProjectedEvent, job: JobEvent): void {
  const jobID = event.subject.id;

  match(job)
    .with({ kind: 'tasks.scheduled' }, (scheduled) => {
      sql.run(
        `INSERT INTO tasks_jobs
          (job_id, scheduled_event_id, name_digest, brief_digest, tools, trigger, state, after_ms,
            next_fire_at_ms, armed_key, fires, skips, task_id, created_at_ms)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
        jobID,
        event.eventID,
        scheduled.open.nameDigest,
        scheduled.open.briefDigest,
        JSON.stringify(scheduled.open.tools),
        JSON.stringify(scheduled.open.trigger),
        pickArmedState(scheduled.open.armed),
        scheduled.open.afterMs,
        scheduled.open.armed.dueAtMs,
        scheduled.open.armed.key,
        scheduled.open.taskID,
        event.atMs,
      );

      sql.run(
        `INSERT INTO tasks_items
          (task_id, job_id, started_event_id, name_digest, brief_digest, state, tools, run_event_id,
            run_at_ms, created_at_ms, cleaned)
          VALUES (?, ?, ?, ?, ?, 'idle', ?, ?, ?, ?, 0)`,
        scheduled.open.taskID,
        jobID,
        event.eventID,
        scheduled.open.nameDigest,
        scheduled.open.briefDigest,
        JSON.stringify(scheduled.open.tools),
        event.eventID,
        event.atMs,
        event.atMs,
      );
    })
    .with({ kind: 'tasks.fired' }, (fired) => {
      sql.run(
        `UPDATE tasks_jobs SET state = CASE WHEN state = 'scheduled' THEN ? ELSE state END,
          after_ms = MAX(after_ms, ?), next_fire_at_ms = CASE WHEN state = 'scheduled' THEN ? ELSE NULL END,
          armed_key = CASE WHEN state = 'scheduled' THEN ? ELSE NULL END, fires = fires + 1,
          queued_slot_ms = NULL WHERE job_id = ?`,
        pickArmedState(fired.open.armed),
        fired.open.slotMs,
        fired.open.armed.dueAtMs,
        fired.open.armed.key,
        jobID,
      );

      sql.run(
        `UPDATE tasks_items SET state = 'running', run_event_id = ?, run_at_ms = ?,
          reply_event_id = NULL, reply_seq = NULL, ended_at_ms = NULL, hop = 0,
          read_message_id = NULL
          WHERE task_id = ? AND job_id = ? AND state = 'idle'`,
        event.eventID,
        event.atMs,
        fired.open.taskID,
        jobID,
      );

      // The messages that waited for this run join it. A fire starts the hop count again.
      sql.run(
        `UPDATE tasks_messages SET run_event_id = ?, state = 'sent'
          WHERE to_task = ? AND state = 'next-run'`,
        event.eventID,
        fired.open.taskID,
      );
    })
    .with({ kind: 'tasks.skipped' }, (skipped) => {
      sql.run(
        `UPDATE tasks_jobs SET state = ?, after_ms = ?, next_fire_at_ms = ?, armed_key = ?,
          skips = skips + 1 WHERE job_id = ? AND state = 'scheduled'`,
        pickArmedState(skipped.open.armed),
        skipped.open.slotMs,
        skipped.open.armed.dueAtMs,
        skipped.open.armed.key,
        jobID,
      );
    })
    .with({ kind: 'tasks.queued' }, (queued) => {
      // A newer slot replaces one that still waits, which counts as skipped.
      sql.run(
        `UPDATE tasks_jobs SET state = ?, after_ms = ?, next_fire_at_ms = ?, armed_key = ?,
          skips = skips + (queued_slot_ms IS NOT NULL), queued_slot_ms = ?
          WHERE job_id = ? AND state = 'scheduled'`,
        pickArmedState(queued.open.armed),
        queued.open.slotMs,
        queued.open.armed.dueAtMs,
        queued.open.armed.key,
        queued.open.slotMs,
        jobID,
      );
    })
    .with({ kind: 'tasks.waited' }, (waited) => {
      sql.run(
        `UPDATE tasks_jobs SET state = ?, next_fire_at_ms = ?, armed_key = ?
          WHERE job_id = ? AND state = 'scheduled'`,
        pickArmedState(waited.open.armed),
        waited.open.armed.dueAtMs,
        waited.open.armed.key,
        jobID,
      );
    })
    .with({ kind: 'tasks.unscheduled' }, () => {
      sql.run(
        `UPDATE tasks_jobs SET state = 'unscheduled', next_fire_at_ms = NULL, armed_key = NULL,
          queued_slot_ms = NULL WHERE job_id = ? AND state = 'scheduled'`,
        jobID,
      );
    })
    .exhaustive();
}

function pickArmedState(armed: ArmedTimer): 'scheduled' | 'spent' {
  return armed.key === null ? 'spent' : 'scheduled';
}
