import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { P, match } from 'ts-pattern';
import {
  CONVERSATION_ID,
  JOB_SUBJECT_TYPE,
  TASK_EVENT_KINDS,
  TASK_SUBJECT_TYPE,
} from '../constants.ts';
import type { TaskMessagedClear, TasksTables } from '../types.ts';
import { applyJobEvent } from './apply-job-event.ts';
import { parseTaskEvent } from './parse-task-event.ts';
import type { TaskEvent } from './parse-task-event.ts';

// Reads only the event and its own tables, never the clock, so a rebuild gives the same rows. An
// event for a task whose tasks.started was erased finds no row and changes nothing.
export const tasksProjection: Projection<TasksTables> = {
  name: 'items',
  version: '6',
  kinds: TASK_EVENT_KINDS,
  reset: async (db) => {
    await db.deleteFrom('tasks_items').execute();
    await db.deleteFrom('tasks_jobs').execute();
    await db.deleteFrom('tasks_forgets').execute();
    await db.deleteFrom('tasks_messages').execute();
  },
  apply: (db, event) => applyTaskEvent(db, event),
  forget: (db, event) => forgetTaskEvent(db, event),
};

type TasksDb = Transaction<TasksTables>;

async function applyTaskEvent(db: TasksDb, event: EventEnvelope): Promise<void> {
  const parsed = readParsed(event);
  const subjectID = event.subject.id;

  await match(parsed)
    .with({ kind: 'tasks.started' }, async (started) => {
      await db
        .insertInto('tasks_items')
        .values({
          task_id: subjectID,
          job_id: null,
          started_event_id: event.eventID,
          name_digest: started.clear.nameDigest,
          brief_digest: started.clear.briefDigest,
          state: 'running',
          tools: JSON.stringify(started.clear.tools),
          reach: JSON.stringify(started.clear.reach),
          run_event_id: event.eventID,
          run_id: null,
          run_at_ms: event.atMs,
          reply_event_id: null,
          reply_seq: null,
          created_at_ms: event.atMs,
          ended_at_ms: null,
          cleaned: 0,
          hop: started.clear.hop ?? 0,
          read_message_id: null,
          starter_thread: started.clear.starterThread,
          limit_turns: started.clear.limits.turns,
          limit_dollars: started.clear.limits.dollars,
          used_turns: 0,
          used_dollars: 0,
          limit_meter: null,
          model: started.clear.model === undefined ? null : JSON.stringify(started.clear.model),
          memory: started.clear.memory ?? 'read',
          context: 'fresh',
        })
        .execute();
    })
    .with({ kind: 'tasks.run-opened' }, async (opened) => {
      await db
        .updateTable('tasks_items')
        .set({ run_id: subjectID })
        .where('task_id', '=', opened.clear.taskID)
        .execute();
    })
    .with({ kind: 'tasks.replied' }, async (replied) => {
      if (!replied.clear.final) {
        return;
      }

      await db
        .updateTable('tasks_items')
        .set({ reply_event_id: event.eventID, reply_seq: event.seq })
        .where('task_id', '=', subjectID)
        .where('state', 'in', ['running', 'limited'])
        .execute();
    })
    .with({ kind: 'tasks.ended' }, async (ended) => {
      await db
        .updateTable('tasks_items')
        .set({ state: ended.clear.state, ended_at_ms: event.atMs })
        .where('task_id', '=', subjectID)
        .where('state', 'in', ['running', 'idle', 'limited'])
        .execute();

      await insertToConversation(db, event, { kind: 'report', hop: ended.clear.reportHop }, 'live');
    })
    .with({ kind: 'tasks.rested' }, async (rested) => {
      await db
        .updateTable('tasks_items')
        .set({ state: 'idle', ended_at_ms: event.atMs })
        .where('task_id', '=', subjectID)
        .where('state', 'in', ['running', 'limited'])
        .execute();

      await insertToConversation(
        db,
        event,
        { kind: 'report', hop: rested.clear.reportHop },
        'live',
      );
    })
    .with({ kind: 'tasks.forgotten' }, async (forgotten) => {
      await db
        .insertInto('tasks_forgets')
        .values({
          task_id: forgotten.clear.taskID,
          run_id: subjectID,
          boot_id: forgotten.clear.bootID,
          ready: 0,
          forgotten_at_ms: event.atMs,
        })
        .onConflict((conflict) =>
          conflict.column('task_id').doUpdateSet({ boot_id: forgotten.clear.bootID, ready: 0 }),
        )
        .execute();
    })
    .with({ kind: 'tasks.forget-ready' }, async (ready) => {
      await db
        .updateTable('tasks_forgets')
        .set({ ready: 1 })
        .where('task_id', '=', ready.clear.taskID)
        .execute();
    })
    .with({ kind: 'tasks.forget-settled' }, async (settled) => {
      await db.deleteFrom('tasks_forgets').where('task_id', '=', settled.clear.taskID).execute();
    })
    .with({ kind: 'tasks.messaged' }, async (messaged) => {
      await insertMessage(db, event, messaged.clear, 'live');
    })
    .with({ kind: 'tasks.delivered' }, async (delivered) => {
      const receiver = await readRunEventID(db, subjectID);

      if (receiver === undefined) {
        return;
      }

      const isSent = delivered.clear.state === 'sent';

      await db
        .insertInto('tasks_messages')
        .values({
          message_id: event.eventID,
          kind: 'message',
          from_task: delivered.clear.sender,
          to_task: subjectID,
          hop: 0,
          state: delivered.clear.state,
          wakes: Number(isSent),
          run_event_id: isSent ? receiver : null,
          sent_at_ms: event.atMs,
          sender: delivered.clear.sender,
          source_type: delivered.clear.source.type,
          source_id: delivered.clear.source.id,
          delivery_key: delivered.clear.key,
        })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    })
    .with({ kind: 'tasks.read' }, async (read) => {
      await db
        .updateTable('tasks_items')
        .set({ read_message_id: read.clear.messageID })
        .where('task_id', '=', subjectID)
        .where('run_event_id', '=', read.clear.runEventID)
        .execute();
    })
    .with({ kind: 'tasks.limited' }, async (limited) => {
      await insertToConversation(db, event, { kind: 'notice', hop: limited.clear.hop }, 'live');
    })
    .with({ kind: 'tasks.cleaned' }, async () => {
      await db
        .updateTable('tasks_items')
        .set({ cleaned: 1 })
        .where('task_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'tasks.cleanup-due' }, async () => {
      await db
        .updateTable('tasks_items')
        .set({ cleaned: 0 })
        .where('task_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'tasks.metered' }, async (metered) => {
      await db
        .updateTable('tasks_items')
        .set((eb) => ({
          used_turns: eb('used_turns', '+', metered.clear.turns),
          used_dollars: eb('used_dollars', '+', metered.clear.dollars),
        }))
        .where('run_id', '=', metered.clear.runID)
        .execute();
    })
    .with({ kind: 'tasks.limit-reached' }, async (reached) => {
      await db
        .updateTable('tasks_items')
        .set({ state: 'limited', limit_meter: reached.clear.meter })
        .where('run_id', '=', reached.clear.runID)
        .where('state', '=', 'running')
        .execute();
    })
    .with({ kind: 'tasks.limits-raised' }, async (raised) => {
      await db
        .updateTable('tasks_items')
        .set({
          state: 'running',
          limit_meter: null,
          limit_turns: raised.clear.limits.turns,
          limit_dollars: raised.clear.limits.dollars,
        })
        .where('run_id', '=', raised.clear.runID)
        .where('state', '=', 'limited')
        .execute();
    })
    .with(
      {
        kind: P.union(
          'tasks.scheduled',
          'tasks.fired',
          'tasks.skipped',
          'tasks.waited',
          'tasks.rearmed',
          'tasks.unscheduled',
        ),
      },
      (job) => applyJobEvent(db, event, job),
    )
    .exhaustive();
}

function readParsed(event: EventEnvelope): TaskEvent {
  const parsed = parseTaskEvent(event.kind, event.clear);

  invariant(parsed.kind === 'valid', () => `tasks projection got a bad event ${event.eventID}`);

  return parsed.input;
}

// live: the event is applied as it is written, so its sender's row must exist. erased: the event
// was erased with a forgotten sender, and its row stays, as the live path kept it.
type RowPath = 'live' | 'erased';

interface ConversationRow {
  readonly kind: 'report' | 'notice';
  readonly hop: number | undefined;
}

// A report or notice a task delivered to the main thread, kept with its hop.
async function insertToConversation(
  db: TasksDb,
  event: EventEnvelope,
  sent: ConversationRow,
  path: RowPath,
): Promise<void> {
  if (sent.hop === undefined || (path === 'live' && !(await probeTaskRow(db, event.subject.id)))) {
    return;
  }

  await writeMessageRow(db, event, {
    kind: sent.kind,
    clear: {
      from: event.subject.id,
      to: CONVERSATION_ID,
      hop: sent.hop,
      state: 'sent',
      wakes: false,
    },
    runEventID: null,
  });
}

async function probeTaskRow(db: TasksDb, taskID: string): Promise<boolean> {
  return (await readRunEventID(db, taskID)) !== undefined;
}

async function readRunEventID(db: TasksDb, taskID: string): Promise<string | undefined> {
  const row = await db
    .selectFrom('tasks_items')
    .select('run_event_id')
    .where('task_id', '=', taskID)
    .executeTakeFirst();

  return row?.run_event_id;
}

interface MessageRow {
  readonly kind: 'message' | 'report' | 'notice';
  readonly clear: TaskMessagedClear;
  readonly runEventID: string | null;
}

// A row the live path already wrote stays as it is, since later events may have moved it.
async function writeMessageRow(db: TasksDb, event: EventEnvelope, row: MessageRow): Promise<void> {
  await db
    .insertInto('tasks_messages')
    .values({
      message_id: event.eventID,
      kind: row.kind,
      from_task: row.clear.from,
      to_task: row.clear.to,
      hop: row.clear.hop,
      state: row.clear.state,
      wakes: Number(row.clear.wakes),
      run_event_id: row.runEventID,
      sent_at_ms: event.atMs,
      sender: null,
      source_type: null,
      source_id: null,
      delivery_key: null,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

// A message joins the receiver's current run when sent, or waits for its next run. A message to a
// task needs the task's row, which a forgotten receiver no longer has.
async function insertMessage(
  db: TasksDb,
  event: EventEnvelope,
  clear: TaskMessagedClear,
  path: RowPath,
): Promise<void> {
  if (clear.to === CONVERSATION_ID) {
    if (path === 'live' && !(await probeTaskRow(db, event.subject.id))) {
      return;
    }

    await writeMessageRow(db, event, { kind: 'message', clear, runEventID: null });

    return;
  }

  const receiver = await readRunEventID(db, clear.to);

  if (receiver === undefined) {
    return;
  }

  await writeMessageRow(db, event, {
    kind: 'message',
    clear,
    runEventID: clear.state === 'sent' ? receiver : null,
  });
}

// Task and job events are erased as a whole subject, and the rows go with tasks.started or
// tasks.scheduled. A message, report or notice whose sender alone is forgotten keeps its row of IDs,
// so the receiving thread's place in its inbox stays put. A rebuild writes that row here.
async function forgetTaskEvent(db: TasksDb, event: EventEnvelope): Promise<void> {
  await writeKeptRow(db, event);

  if (event.subject.type === JOB_SUBJECT_TYPE && event.kind === 'tasks.scheduled') {
    const jobTask = await db
      .selectFrom('tasks_items')
      .select('task_id')
      .where('job_id', '=', event.subject.id)
      .executeTakeFirst();

    if (jobTask !== undefined) {
      await removeMessages(db, jobTask.task_id);
    }

    await db.deleteFrom('tasks_jobs').where('job_id', '=', event.subject.id).execute();
    await db.deleteFrom('tasks_items').where('job_id', '=', event.subject.id).execute();

    return;
  }

  if (event.subject.type !== TASK_SUBJECT_TYPE) {
    return;
  }

  if (event.kind === 'tasks.started') {
    await removeMessages(db, event.subject.id);

    await db.deleteFrom('tasks_items').where('task_id', '=', event.subject.id).execute();

    return;
  }

  if (event.kind === 'tasks.replied') {
    await db
      .updateTable('tasks_items')
      .set({ reply_event_id: null })
      .where('task_id', '=', event.subject.id)
      .where('reply_seq', 'is not', null)
      .where('reply_seq', '<=', event.seq)
      .execute();
  }
}

const KEPT_KINDS: ReadonlySet<string> = new Set([
  'tasks.messaged',
  'tasks.limited',
  'tasks.ended',
  'tasks.rested',
]);

async function writeKeptRow(db: TasksDb, event: EventEnvelope): Promise<void> {
  if (!KEPT_KINDS.has(event.kind)) {
    return;
  }

  await match(readParsed(event))
    .with({ kind: 'tasks.messaged' }, (messaged) =>
      insertMessage(db, event, messaged.clear, 'erased'),
    )
    .with({ kind: 'tasks.limited' }, (limited) =>
      insertToConversation(db, event, { kind: 'notice', hop: limited.clear.hop }, 'erased'),
    )
    .with({ kind: P.union('tasks.ended', 'tasks.rested') }, (ended) =>
      insertToConversation(db, event, { kind: 'report', hop: ended.clear.reportHop }, 'erased'),
    )
    .otherwise(() => Promise.resolve());
}

async function removeMessages(db: TasksDb, taskID: string): Promise<void> {
  await db.deleteFrom('tasks_messages').where('to_task', '=', taskID).execute();
}
