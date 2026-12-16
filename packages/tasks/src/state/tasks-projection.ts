import type { EventEnvelope, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { P, match } from 'ts-pattern';
import {
  CONVERSATION_ID,
  JOB_SUBJECT_TYPE,
  TASK_EVENT_KINDS,
  TASK_SUBJECT_TYPE,
} from '../constants.ts';
import { applyJobEvent } from './apply-job-event.ts';
import { parseTaskEvent } from './parse-task-event.ts';

// Reads only the event and its own tables, never the clock, so a rebuild gives the same rows. An event
// for a task whose tasks.started was erased finds no row and changes nothing.
export const tasksProjection: Projection = {
  owner: 'tasks',
  name: 'items',
  version: '2',
  kinds: TASK_EVENT_KINDS,
  reset(sql) {
    sql.run('DELETE FROM tasks_items');
    sql.run('DELETE FROM tasks_jobs');
    sql.run('DELETE FROM tasks_forgets');
    sql.run('DELETE FROM tasks_messages');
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
            run_at_ms, created_at_ms, cleaned, hop)
          VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, 0, ?)`,
        taskID,
        event.eventID,
        started.open.nameDigest,
        started.open.briefDigest,
        JSON.stringify(started.open.tools),
        event.eventID,
        event.atMs,
        event.atMs,
        started.open.hop ?? 0,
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

      insertReport(sql, event, ended.open.reportHop);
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
    .with({ kind: 'tasks.rested' }, (rested) => {
      sql.run(
        "UPDATE tasks_items SET state = 'idle', ended_at_ms = ? WHERE task_id = ? AND state = 'running'",
        event.atMs,
        taskID,
      );

      insertReport(sql, event, rested.open.reportHop);
    })
    .with({ kind: 'tasks.messaged' }, (messaged) => {
      const subjectRow = sql.get('SELECT run_event_id FROM tasks_items WHERE task_id = ?', taskID);

      if (subjectRow === undefined) {
        return;
      }

      // A message to a running task joins its current run; one to a resting task waits for the
      // fire that opens its next run.
      const runEventID =
        messaged.open.state === 'sent' && messaged.open.to !== CONVERSATION_ID
          ? subjectRow['run_event_id']
          : null;

      const runEventIDValue = typeof runEventID === 'string' ? runEventID : null;

      sql.run(
        `INSERT INTO tasks_messages
          (message_id, kind, from_task, to_task, hop, state, wakes, run_event_id, sent_at_ms)
          VALUES (?, 'message', ?, ?, ?, ?, ?, ?, ?)`,
        event.eventID,
        messaged.open.from,
        messaged.open.to,
        messaged.open.hop,
        messaged.open.state,
        Number(messaged.open.wakes),
        runEventIDValue,
        event.atMs,
      );
    })
    .with({ kind: 'tasks.read' }, (read) => {
      sql.run(
        'UPDATE tasks_items SET read_message_id = ? WHERE task_id = ? AND run_event_id = ?',
        read.open.messageID,
        taskID,
        read.open.runEventID,
      );
    })
    .with({ kind: 'tasks.limited' }, (limited) => {
      if (sql.get('SELECT 1 FROM tasks_items WHERE task_id = ?', taskID) === undefined) {
        return;
      }

      sql.run(
        `INSERT INTO tasks_messages
          (message_id, kind, from_task, to_task, hop, state, wakes, run_event_id, sent_at_ms)
          VALUES (?, 'notice', ?, ?, ?, 'sent', 0, NULL, ?)`,
        event.eventID,
        taskID,
        CONVERSATION_ID,
        limited.open.hop,
        event.atMs,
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

// A report or notice the end of a run delivered to the main thread, kept with its hop.
function insertReport(sql: Sql, event: ProjectedEvent, reportHop: number | undefined): void {
  if (
    reportHop === undefined ||
    sql.get('SELECT 1 FROM tasks_items WHERE task_id = ?', event.subject.id) === undefined
  ) {
    return;
  }

  sql.run(
    `INSERT INTO tasks_messages
      (message_id, kind, from_task, to_task, hop, state, wakes, run_event_id, sent_at_ms)
      VALUES (?, 'report', ?, ?, ?, 'sent', 0, NULL, ?)`,
    event.eventID,
    event.subject.id,
    CONVERSATION_ID,
    reportHop,
    event.atMs,
  );
}

// Task and job events are erased as a whole subject, and the rows go with tasks.started or
// tasks.scheduled. A message whose sender alone is forgotten keeps its row of IDs, so the receiving
// thread's place in its inbox stays put.
function forgetTaskEvent(sql: Sql, event: EventEnvelope): void {
  if (event.subject.type === JOB_SUBJECT_TYPE && event.kind === 'tasks.scheduled') {
    const jobTaskID = sql.get(
      'SELECT task_id FROM tasks_items WHERE job_id = ?',
      event.subject.id,
    )?.['task_id'];

    if (typeof jobTaskID === 'string') {
      removeMessages(sql, jobTaskID);
    }

    sql.run('DELETE FROM tasks_jobs WHERE job_id = ?', event.subject.id);
    sql.run('DELETE FROM tasks_items WHERE job_id = ?', event.subject.id);

    return;
  }

  if (event.subject.type !== TASK_SUBJECT_TYPE) {
    return;
  }

  if (event.kind === 'tasks.started') {
    removeMessages(sql, event.subject.id);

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

function removeMessages(sql: Sql, taskID: string): void {
  sql.run('DELETE FROM tasks_messages WHERE to_task = ? OR from_task = ?', taskID, taskID);
}
