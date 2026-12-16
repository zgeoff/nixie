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
      | 'tasks.waited'
      | 'tasks.unscheduled';
  }
>;

// Reads only the event and tasks_jobs. An event of a job that is no longer scheduled changes
// nothing, so a late fire never revives a job the owner took off.
export function applyJobEvent(sql: Sql, event: ProjectedEvent, job: JobEvent): void {
  const jobID = event.subject.id;

  match(job)
    .with({ kind: 'tasks.scheduled' }, (scheduled) => {
      sql.run(
        `INSERT INTO tasks_jobs
          (job_id, scheduled_event_id, name_digest, brief_digest, tools, trigger, state, after_ms,
            next_fire_at_ms, armed_key, fires, skips, created_at_ms)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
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
        event.atMs,
      );
    })
    .with({ kind: 'tasks.fired' }, (fired) => {
      sql.run(
        `UPDATE tasks_jobs SET state = ?, after_ms = ?, next_fire_at_ms = ?, armed_key = ?,
          fires = fires + 1, last_task_id = ? WHERE job_id = ? AND state = 'scheduled'`,
        pickArmedState(fired.open.armed),
        fired.open.slotMs,
        fired.open.armed.dueAtMs,
        fired.open.armed.key,
        fired.open.taskID,
        jobID,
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
        `UPDATE tasks_jobs SET state = 'unscheduled', next_fire_at_ms = NULL, armed_key = NULL
          WHERE job_id = ? AND state = 'scheduled'`,
        jobID,
      );
    })
    .exhaustive();
}

function pickArmedState(armed: ArmedTimer): 'scheduled' | 'spent' {
  return armed.key === null ? 'spent' : 'scheduled';
}
