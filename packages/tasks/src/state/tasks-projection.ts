import type { EventEnvelope, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { P, match } from 'ts-pattern';
import { JOB_SUBJECT_TYPE, TASK_EVENT_KINDS, TASK_SUBJECT_TYPE } from '../constants.ts';
import { applyJobEvent } from './apply-job-event.ts';
import { parseTaskEvent } from './parse-task-event.ts';

// Reads only the event and its own tables, never the clock, so a rebuild gives the same rows. An event
// for a task whose tasks.started was erased finds no row and changes nothing.
export const tasksProjection: Projection = {
  owner: 'tasks',
  name: 'items',
  version: '1',
  kinds: TASK_EVENT_KINDS,
  reset(sql) {
    sql.run('DELETE FROM tasks_items');
    sql.run('DELETE FROM tasks_jobs');
    sql.run('DELETE FROM tasks_forgets');
  },
  apply(sql, event) {
    applyTaskEvent(sql, event);
  },
  forget(sql, event) {
    forgetTaskEvent(sql, event);
  },
};

function applyTaskEvent(sql: Sql, event: ProjectedEvent): void {
  const parsed = parseTaskEvent(event.kind, event.open);

  invariant(parsed.kind === 'valid', () => `tasks projection got a bad event ${event.eventID}`);

  const taskID = event.subject.id;

  match(parsed.input)
    .with({ kind: 'tasks.started' }, (started) => {
      sql.run(
        `INSERT INTO tasks_items
          (task_id, started_event_id, name_digest, brief_digest, state, tools, run_event_id,
            run_at_ms, created_at_ms, cleaned)
          VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, 0)`,
        taskID,
        event.eventID,
        started.open.nameDigest,
        started.open.briefDigest,
        JSON.stringify(started.open.tools),
        event.eventID,
        event.atMs,
        event.atMs,
      );
    })
    .with({ kind: 'tasks.replied' }, (replied) => {
      if (!replied.open.final) {
        return;
      }

      sql.run(
        `UPDATE tasks_items SET reply_event_id = ?, reply_seq = ?
          WHERE task_id = ? AND state = 'running'`,
        event.eventID,
        event.seq,
        taskID,
      );
    })
    .with({ kind: 'tasks.ended' }, (ended) => {
      sql.run(
        `UPDATE tasks_items SET state = ?, ended_at_ms = ?
          WHERE task_id = ? AND state IN ('running', 'idle')`,
        ended.open.state,
        event.atMs,
        taskID,
      );
    })
    .with({ kind: 'tasks.forgotten' }, (forgotten) => {
      sql.run(
        `INSERT INTO tasks_forgets (task_id, boot_id, ready, forgotten_at_ms) VALUES (?, ?, 0, ?)
          ON CONFLICT (task_id) DO UPDATE SET boot_id = excluded.boot_id, ready = 0`,
        taskID,
        forgotten.open.bootID,
        event.atMs,
      );
    })
    .with({ kind: 'tasks.forget-ready' }, () => {
      sql.run('UPDATE tasks_forgets SET ready = 1 WHERE task_id = ?', taskID);
    })
    .with({ kind: 'tasks.forget-settled' }, () => {
      sql.run('DELETE FROM tasks_forgets WHERE task_id = ?', taskID);
    })
    .with({ kind: 'tasks.rested' }, () => {
      sql.run(
        "UPDATE tasks_items SET state = 'idle', ended_at_ms = ? WHERE task_id = ? AND state = 'running'",
        event.atMs,
        taskID,
      );
    })
    .with({ kind: 'tasks.cleaned' }, () => {
      sql.run('UPDATE tasks_items SET cleaned = 1 WHERE task_id = ?', taskID);
    })
    .with({ kind: 'tasks.cleanup-due' }, () => {
      sql.run('UPDATE tasks_items SET cleaned = 0 WHERE task_id = ?', taskID);
    })
    .with(
      {
        kind: P.union(
          'tasks.scheduled',
          'tasks.fired',
          'tasks.skipped',
          'tasks.queued',
          'tasks.waited',
          'tasks.unscheduled',
        ),
      },
      (job) => {
        applyJobEvent(sql, event, job);
      },
    )
    .exhaustive();
}

// Task and job events are erased as a whole subject, which erases tasks.started or tasks.scheduled
// and so the rows. A job's task row goes with the job's tasks.scheduled.
function forgetTaskEvent(sql: Sql, event: EventEnvelope): void {
  if (event.subject.type === JOB_SUBJECT_TYPE && event.kind === 'tasks.scheduled') {
    sql.run('DELETE FROM tasks_jobs WHERE job_id = ?', event.subject.id);
    sql.run('DELETE FROM tasks_items WHERE job_id = ?', event.subject.id);

    return;
  }

  if (event.subject.type !== TASK_SUBJECT_TYPE) {
    return;
  }

  if (event.kind === 'tasks.started') {
    sql.run('DELETE FROM tasks_items WHERE task_id = ?', event.subject.id);

    return;
  }

  if (event.kind === 'tasks.replied') {
    sql.run(
      `UPDATE tasks_items SET reply_event_id = NULL
        WHERE task_id = ? AND reply_seq IS NOT NULL AND reply_seq <= ?`,
      event.subject.id,
      event.seq,
    );
  }
}
