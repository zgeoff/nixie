import type { EventEnvelope, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { P, match } from 'ts-pattern';
import {
  CONVERSATION_ID,
  JOB_SUBJECT_TYPE,
  TASK_EVENT_KINDS,
  TASK_SUBJECT_TYPE,
} from '../constants.ts';
import type { TaskMessagedOpen } from '../types.ts';
import { applyJobEvent } from './apply-job-event.ts';
import { parseTaskEvent } from './parse-task-event.ts';

// Reads only the event and its own tables, never the clock, so a rebuild gives the same rows. An event
// for a task whose tasks.started was erased finds no row and changes nothing.
export const tasksProjection: Projection = {
  owner: 'tasks',
  name: 'items',
  version: '4',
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

      insertToConversation(sql, event, { kind: 'report', hop: ended.open.reportHop }, 'live');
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

      insertToConversation(sql, event, { kind: 'report', hop: rested.open.reportHop }, 'live');
    })
    .with({ kind: 'tasks.messaged' }, (messaged) => {
      insertMessage(sql, event, messaged.open, 'live');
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
      insertToConversation(sql, event, { kind: 'notice', hop: limited.open.hop }, 'live');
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

// live: the event is applied as it is written, so its sender's row must exist. erased: the event
// was erased with a forgotten sender, and its row stays, as the live path kept it.
type RowPath = 'live' | 'erased';

interface ConversationRow {
  readonly kind: 'report' | 'notice';
  readonly hop: number | undefined;
}

// A report or notice a task delivered to the main thread, kept with its hop.
function insertToConversation(
  sql: Sql,
  event: ProjectedEvent | EventEnvelope,
  sent: ConversationRow,
  path: RowPath,
): void {
  if (sent.hop === undefined || (path === 'live' && !hasTaskRow(sql, event.subject.id))) {
    return;
  }

  writeMessageRow(sql, event, {
    kind: sent.kind,
    open: {
      from: event.subject.id,
      to: CONVERSATION_ID,
      hop: sent.hop,
      state: 'sent',
      wakes: false,
    },
    runEventID: null,
  });
}

function hasTaskRow(sql: Sql, taskID: string): boolean {
  return sql.get('SELECT 1 FROM tasks_items WHERE task_id = ?', taskID) !== undefined;
}

interface MessageRow {
  readonly kind: 'message' | 'report' | 'notice';
  readonly open: Pick<TaskMessagedOpen, 'from' | 'to' | 'hop' | 'state' | 'wakes'>;
  readonly runEventID: string | null;
}

// A row the live path already wrote stays as it is, since later events may have moved it.
function writeMessageRow(sql: Sql, event: ProjectedEvent | EventEnvelope, row: MessageRow): void {
  sql.run(
    `INSERT OR IGNORE INTO tasks_messages
      (message_id, kind, from_task, to_task, hop, state, wakes, run_event_id, sent_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    event.eventID,
    row.kind,
    row.open.from,
    row.open.to,
    row.open.hop,
    row.open.state,
    Number(row.open.wakes),
    row.runEventID,
    event.atMs,
  );
}

// A message joins the receiver's current run when sent, or waits for its next run. A message to a
// task needs the task's row, which a forgotten receiver no longer has.
function insertMessage(
  sql: Sql,
  event: ProjectedEvent | EventEnvelope,
  open: TaskMessagedOpen,
  path: RowPath,
): void {
  if (open.to === CONVERSATION_ID) {
    if (path === 'live' && !hasTaskRow(sql, event.subject.id)) {
      return;
    }

    writeMessageRow(sql, event, { kind: 'message', open, runEventID: null });

    return;
  }

  const receiver = sql.get('SELECT run_event_id FROM tasks_items WHERE task_id = ?', open.to);

  if (receiver === undefined) {
    return;
  }

  const runEventID = open.state === 'sent' ? receiver['run_event_id'] : null;

  writeMessageRow(sql, event, {
    kind: 'message',
    open,
    runEventID: typeof runEventID === 'string' ? runEventID : null,
  });
}

// Task and job events are erased as a whole subject, and the rows go with tasks.started or
// tasks.scheduled. A message, report or notice whose sender alone is forgotten keeps its row of IDs,
// so the receiving thread's place in its inbox stays put. A rebuild writes that row here.
function forgetTaskEvent(sql: Sql, event: EventEnvelope): void {
  writeKeptRow(sql, event);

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

function writeKeptRow(sql: Sql, event: EventEnvelope): void {
  if (
    event.kind !== 'tasks.messaged' &&
    event.kind !== 'tasks.limited' &&
    event.kind !== 'tasks.ended' &&
    event.kind !== 'tasks.rested'
  ) {
    return;
  }

  const parsed = parseTaskEvent(event.kind, event.open);

  invariant(parsed.kind === 'valid', () => `tasks projection got a bad event ${event.eventID}`);

  match(parsed.input)
    .with({ kind: 'tasks.messaged' }, (messaged) => {
      insertMessage(sql, event, messaged.open, 'erased');
    })
    .with({ kind: 'tasks.limited' }, (limited) => {
      insertToConversation(sql, event, { kind: 'notice', hop: limited.open.hop }, 'erased');
    })
    .with({ kind: P.union('tasks.ended', 'tasks.rested') }, (ended) => {
      insertToConversation(sql, event, { kind: 'report', hop: ended.open.reportHop }, 'erased');
    })
    .otherwise(() => {
      // only the kinds above hold a row a forgotten sender leaves behind
    });
}

function removeMessages(sql: Sql, taskID: string): void {
  sql.run('DELETE FROM tasks_messages WHERE to_task = ?', taskID);
}
