import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskChangeRow, TaskItemRow, TasksTables } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { parseAskKeys } from './parse-ask-keys.ts';
import { parseDefinition } from './parse-definition.ts';
import { parseWorkClear } from './parse-work-clear.ts';
import type { WorkClear } from './parse-work-clear.ts';
import { toTaskThreadID } from './to-task-thread-id.ts';

const TABLES = [
  'tasks_changes',
  'tasks_kept',
  'tasks_asks',
  'tasks_waits',
  'tasks_skipped',
  'tasks_runs',
  'tasks_tasks',
] as const;

// Each task and each of its runs, with what each asked, waited for and changed. A forgotten task's rows
// go with the event that created it, except the IDs of what asked for it.
export const WORK_PROJECTION: Projection<TasksTables> = {
  name: 'work',
  version: 5,
  kinds: Object.values(TASK_KINDS),
  reset: async (db) => {
    for (const table of TABLES) {
      await db.deleteFrom(table).execute();
    }

    await db.deleteFrom('tasks_starters').execute();
  },
  apply: applyWorkEvent,
  forget: forgetWorkEvent,
};

type TasksDb = Transaction<TasksTables>;

async function applyWorkEvent(db: TasksDb, event: EventEnvelope): Promise<void> {
  const id = event.subject.id;

  // A rebuild meets the later events of a forgotten task, whose row is gone, and keeps none of them.
  if (event.subject.type === TASK_SUBJECT_TYPE && event.kind !== TASK_KINDS.created) {
    const task = await readTaskRow(db, id);

    if (task === undefined) {
      return;
    }
  }

  await match(parseWorkClear(event.kind, event.clear))
    .with({ kind: TASK_KINDS.created }, (created) => insertTask(db, event, created.clear))
    .with({ kind: TASK_KINDS.changed }, (changed) => applyChanged(db, event, changed.clear))
    .with({ kind: TASK_KINDS.undone }, (undone) => applyUndone(db, id, undone.clear))
    .with({ kind: TASK_KINDS.runOpened }, (opened) => insertRun(db, event, opened.clear))
    .with({ kind: TASK_KINDS.replied }, (replied) =>
      setRun(db, replied.clear.runID, {
        reply_event_id: event.eventID,
        last_active_at_ms: event.atMs,
      }),
    )
    .with({ kind: TASK_KINDS.reported }, async (reported) => {
      const replyID = reported.clear.replyID;

      await setTask(db, id, { reply_event_id: replyID });

      await db
        .updateTable('tasks_runs')
        .set({ report_event_id: replyID })
        .where('task_id', '=', id)
        .where('reply_event_id', '=', replyID)
        .execute();
    })
    .with({ kind: TASK_KINDS.runEnded }, async (ended) => {
      await setRun(db, id, {
        state: ended.clear.outcome,
        ended_at_ms: event.atMs,
        last_active_at_ms: event.atMs,
        ...(ended.clear.outcome === 'failed' ? { failure_event_id: event.eventID } : {}),
      });

      await db.deleteFrom('tasks_asks').where('run_id', '=', id).execute();
    })
    .with({ kind: TASK_KINDS.ending }, () => setTask(db, id, { ending_event_id: event.eventID }))
    .with({ kind: TASK_KINDS.ended }, (ended) => applyEnded(db, event, ended.clear.state))
    .with({ kind: TASK_KINDS.skipped }, async (skipped) => {
      await db
        .insertInto('tasks_skipped')
        .values({
          event_id: event.eventID,
          task_id: id,
          wait_id: skipped.clear.waitID,
          at_ms: event.atMs,
          reason: skipped.clear.reason,
        })
        .execute();
    })
    .with({ kind: TASK_KINDS.toolGone }, () => Promise.resolve())
    .with({ kind: TASK_KINDS.waitBroken }, (broken) =>
      setTask(db, id, { wait_break: broken.clear.reason }),
    )
    .with({ kind: TASK_KINDS.waitSet }, async (set) => {
      await setTask(db, id, { wait_break: null });

      await db
        .insertInto('tasks_waits')
        .values({ wait_id: set.clear.waitID, task_id: id })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    })
    .with({ kind: TASK_KINDS.woken }, async () => {
      // A message can wake the task but cannot bring back a forgotten trigger.
      await db
        .updateTable('tasks_tasks')
        .set({ wait_break: null })
        .where('task_id', '=', id)
        .where('wait_break', '!=', 'forgotten')
        .execute();

      await db
        .updateTable('tasks_runs')
        .set({ has_unheard: 0 })
        .where('task_id', '=', id)
        .where('state', '=', 'open')
        .execute();
    })
    .with({ kind: TASK_KINDS.metered }, async (metered) => {
      const unpriced = metered.clear.dollars === null ? 1 : 0;

      await db
        .updateTable('tasks_runs')
        .set((eb) => ({
          used_turns: eb('used_turns', '+', metered.clear.turns),
          used_dollars: eb('used_dollars', '+', metered.clear.dollars ?? 0),
          unpriced: eb('unpriced', '+', unpriced),
          last_active_at_ms: event.atMs,
        }))
        .where('run_id', '=', id)
        .execute();
    })
    .with({ kind: TASK_KINDS.transcriptErased }, async (erased) => {
      await db
        .updateTable('tasks_runs')
        .set({ is_transcript_erased: 1 })
        .where('task_id', '=', id)
        .where('thread_id', '=', erased.clear.threadID)
        .execute();
    })
    .with({ kind: TASK_KINDS.asked }, (asked) => applyAsked(db, event, asked.clear))
    .with({ kind: TASK_KINDS.askClosed }, async (closed) => {
      await db
        .deleteFrom('tasks_asks')
        .where('run_id', '=', id)
        .where('asked', '=', closed.clear.asked)
        .execute();

      await setRun(db, id, { has_unheard: closed.clear.isUnheard ? 1 : 0 });
    })
    .with({ kind: TASK_KINDS.messageKept }, async (kept) => {
      await db
        .insertInto('tasks_kept')
        .values({
          event_id: event.eventID,
          seq: event.seq,
          task_id: id,
          from_task_id: kept.clear.from,
          sent_by: kept.clear.by,
          from_thread_id: kept.clear.threadID,
          actor_id: event.actorID,
          action_id: kept.clear.actionID,
          at_ms: event.atMs,
        })
        .execute();
    })
    .with({ kind: TASK_KINDS.modelTaken }, (taken) => applyModelTaken(db, id, taken.clear.model))
    .exhaustive();
}

function readTaskRow(db: TasksDb, taskID: string) {
  return db
    .selectFrom('tasks_tasks')
    .select(['definition_event_id', 'definition'])
    .where('task_id', '=', taskID)
    .executeTakeFirst();
}

type ClearOf<Kind extends WorkClear['kind']> = Extract<
  WorkClear,
  { readonly kind: Kind; readonly clear: unknown }
>['clear'];

async function insertTask(
  db: TasksDb,
  event: EventEnvelope,
  created: ClearOf<typeof TASK_KINDS.created>,
): Promise<void> {
  const taskID = event.subject.id;

  await db
    .insertInto('tasks_tasks')
    .values({
      task_id: taskID,
      definition_event_id: event.eventID,
      definition: JSON.stringify(created.definition),
      is_ongoing: created.isOngoing ? 1 : 0,
      thread_id: created.isOngoing ? toTaskThreadID(taskID, null) : null,
      created_at_ms: event.atMs,
      ending_event_id: null,
      state: 'open',
      ended_at_ms: null,
      wait_break: null,
      reply_event_id: null,
      covered: null,
      started_by: created.startedBy,
      started_in: created.startedIn ?? null,
    })
    .execute();

  await insertStarter(db, taskID, created);

  await insertChange(db, event, {
    kind: 'scheduled',
    isOnTrigger: created.definition.startsOn !== null,
    definitionEventID: event.eventID,
    before: null,
  });
}

// A forget leaves this row, so what a forgotten task did still shows only to whoever asked for it.
async function insertStarter(
  db: TasksDb,
  taskID: string,
  created: ClearOf<typeof TASK_KINDS.created>,
): Promise<void> {
  await db
    .insertInto('tasks_starters')
    .values({
      task_id: taskID,
      started_by: created.startedBy,
      started_in: created.startedIn ?? null,
    })
    .execute();
}

interface Change {
  readonly kind: TaskChangeRow['kind'];
  readonly isOnTrigger: boolean;
  readonly definitionEventID: string;
  readonly before: Pick<TaskItemRow, 'definition_event_id' | 'definition'> | null;
}

async function insertChange(db: TasksDb, event: EventEnvelope, change: Change): Promise<void> {
  await db
    .insertInto('tasks_changes')
    .values({
      change_id: event.eventID,
      seq: event.seq,
      task_id: event.subject.id,
      kind: change.kind,
      actor_id: event.actorID,
      at_ms: event.atMs,
      is_on_trigger: change.isOnTrigger ? 1 : 0,
      definition_event_id: change.definitionEventID,
      before_event_id: change.before?.definition_event_id ?? null,
      before_definition: change.before?.definition ?? null,
      is_undone: 0,
    })
    .execute();
}

async function applyChanged(
  db: TasksDb,
  event: EventEnvelope,
  changed: ClearOf<typeof TASK_KINDS.changed>,
): Promise<void> {
  const definition = changed.definition;

  const before = await readTaskRow(db, event.subject.id);

  if (before === undefined) {
    return;
  }

  await setTask(db, event.subject.id, {
    definition_event_id: event.eventID,
    definition: JSON.stringify(definition),
    covered: changed.covered === null ? null : JSON.stringify(changed.covered),
  });

  await insertChange(db, event, {
    kind: 'changed',
    isOnTrigger: definition.startsOn !== null || hasTrigger(before),
    definitionEventID: event.eventID,
    before,
  });
}

async function setTask(
  db: TasksDb,
  taskID: string,
  change: Partial<Omit<TasksTables['tasks_tasks'], 'task_id'>>,
): Promise<void> {
  await db.updateTable('tasks_tasks').set(change).where('task_id', '=', taskID).execute();
}

function hasTrigger(task: Pick<TaskItemRow, 'definition'>): boolean {
  return parseDefinition(task.definition).startsOn !== null;
}

// The rules of a task that ended are gone, so one that comes back has nothing that they cover.
async function applyUndone(
  db: TasksDb,
  taskID: string,
  undone: ClearOf<typeof TASK_KINDS.undone>,
): Promise<void> {
  await db
    .updateTable('tasks_changes')
    .set({ is_undone: 1 })
    .where('change_id', '=', undone.changeID)
    .execute();

  if (undone.isReopened) {
    await setTask(db, taskID, {
      state: 'open',
      ended_at_ms: null,
      ending_event_id: null,
      wait_break: null,
      thread_id: undone.threadID,
      covered: null,
    });
  }
}

// A rebuild meets the runs of a forgotten task, whose own row is gone, and keeps none of them. The run
// reads the messages kept for it.
async function insertRun(
  db: TasksDb,
  event: EventEnvelope,
  opened: ClearOf<typeof TASK_KINDS.runOpened>,
): Promise<void> {
  const task = await readTaskRow(db, opened.taskID);

  if (task === undefined) {
    return;
  }

  await db
    .insertInto('tasks_runs')
    .values({
      run_id: event.subject.id,
      task_id: opened.taskID,
      thread_id: opened.threadID,
      definition_event_id: task.definition_event_id,
      definition: task.definition,
      state: 'open',
      used_turns: 0,
      used_dollars: 0,
      unpriced: 0,
      reply_event_id: null,
      report_event_id: null,
      failure_event_id: null,
      opened_seq: event.seq,
      opened_at_ms: event.atMs,
      ended_at_ms: null,
      last_active_at_ms: event.atMs,
      started_on: opened.startedBy?.on ?? null,
      due_at_ms: opened.startedBy?.dueAtMs ?? null,
      is_late: opened.startedBy?.isLate === true ? 1 : 0,
      has_unheard: 0,
      is_transcript_erased: 0,
    })
    .execute();

  await db.deleteFrom('tasks_kept').where('task_id', '=', opened.taskID).execute();
}

async function setRun(
  db: TasksDb,
  runID: string,
  change: Partial<Omit<TasksTables['tasks_runs'], 'run_id'>>,
): Promise<void> {
  await db.updateTable('tasks_runs').set(change).where('run_id', '=', runID).execute();
}

// A task that ends for good drops the messages its next start would have read. Only a stop is a change
// that someone made.
async function applyEnded(
  db: TasksDb,
  event: EventEnvelope,
  state: ClearOf<typeof TASK_KINDS.ended>['state'],
): Promise<void> {
  const taskID = event.subject.id;

  const before = await readTaskRow(db, taskID);

  await setTask(db, taskID, { state, ended_at_ms: event.atMs });

  await db.deleteFrom('tasks_kept').where('task_id', '=', taskID).execute();

  if (state === 'stopped' && before !== undefined) {
    await insertChange(db, event, {
      kind: 'removed',
      isOnTrigger: hasTrigger(before),
      definitionEventID: before.definition_event_id,
      before,
    });
  }
}

// The same one asked twice is one question, open since the first message with it.
async function applyAsked(
  db: TasksDb,
  event: EventEnvelope,
  asked: ClearOf<typeof TASK_KINDS.asked>,
): Promise<void> {
  const runID = event.subject.id;

  const task = await readTaskRow(db, asked.taskID);

  if (task === undefined) {
    return;
  }

  const open = await db
    .selectFrom('tasks_asks')
    .select('message_keys')
    .where('run_id', '=', runID)
    .where('asked', '=', asked.asked)
    .executeTakeFirst();

  const earlier = open === undefined ? [] : parseAskKeys(open.message_keys);
  const keys = { message_keys: JSON.stringify([...earlier, asked.messageKey]) };

  await db
    .insertInto('tasks_asks')
    .values({
      run_id: runID,
      task_id: asked.taskID,
      asked: asked.asked,
      ...keys,
      since_ms: event.atMs,
    })
    .onConflict((conflict) => conflict.doUpdateSet(keys))
    .execute();

  await setRun(db, runID, { last_active_at_ms: event.atMs });
}

async function applyModelTaken(db: TasksDb, runID: string, model: string | null): Promise<void> {
  const run = await db
    .selectFrom('tasks_runs')
    .select('definition')
    .where('run_id', '=', runID)
    .executeTakeFirst();

  if (run !== undefined) {
    const definition = { ...parseDefinition(run.definition), model };

    await setRun(db, runID, { definition: JSON.stringify(definition) });
  }
}

async function forgetWorkEvent(
  db: TasksDb,
  event: EventEnvelope,
  isReplaying = false,
): Promise<void> {
  if (isReplaying && event.subject.type === RUN_SUBJECT_TYPE) {
    await applyWorkEvent(db, event);

    return;
  }

  if (event.kind !== TASK_KINDS.created) {
    return;
  }

  if (isReplaying) {
    const created = parseWorkClear(event.kind, event.clear);

    if (created.kind === TASK_KINDS.created) {
      await insertStarter(db, event.subject.id, created.clear);
    }

    return;
  }

  for (const table of TABLES) {
    await db.deleteFrom(table).where('task_id', '=', event.subject.id).execute();
  }
}
