import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskCard, TaskChangeRow, TaskItemRow, TasksTables } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { parseAskKeys } from './parse-ask-keys.ts';
import { parseDefinition } from './parse-definition.ts';
import { parseWorkClear } from './parse-work-clear.ts';
import type { WorkClear } from './parse-work-clear.ts';
import { toTaskThreadID } from './to-task-thread-id.ts';

const TABLES = [
  'tasks_pending',
  'tasks_ancestors',
  'tasks_unwoken',
  'tasks_changes',
  'tasks_kept',
  'tasks_asks',
  'tasks_waits',
  'tasks_skipped',
  'tasks_runs',
  'tasks_tasks',
] as const;

// Each task and each of its runs, with what each asked, waited for and changed. A forgotten task's rows
// go with the event that created it.
export const WORK_PROJECTION: Projection<TasksTables> = {
  name: 'work',
  version: 3,
  kinds: Object.values(TASK_KINDS),
  reset: async (db) => {
    for (const table of TABLES) {
      await db.deleteFrom(table).execute();
    }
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
        reply_seq: event.seq,
        last_active_at_ms: event.atMs,
      }),
    )
    .with({ kind: TASK_KINDS.reported }, (reported) =>
      setTask(db, id, { reply_event_id: reported.clear.replyID }),
    )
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
      await setTask(db, id, { wait_break: null });

      await db
        .updateTable('tasks_runs')
        .set({ has_unheard: 0 })
        .where('task_id', '=', id)
        .where('state', '=', 'open')
        .execute();
    })
    .with({ kind: TASK_KINDS.metered }, async (metered) => {
      await db
        .updateTable('tasks_runs')
        .set((eb) => ({
          used_turns: eb('used_turns', '+', metered.clear.turns),
          used_dollars: eb('used_dollars', '+', metered.clear.dollars),
          last_active_at_ms: event.atMs,
        }))
        .where('run_id', '=', id)
        .execute();
    })
    .with({ kind: TASK_KINDS.limitReached }, (reached) =>
      setRun(db, id, { limit_meter: reached.clear.meter }),
    )
    .with({ kind: TASK_KINDS.limitsRaised }, (raised) => {
      const limits = raised.clear.limits;

      return setRun(db, id, {
        limit_meter: null,
        ...(limits === null ? {} : { limit_turns: limits.turns, limit_dollars: limits.dollars }),
      });
    })
    .with({ kind: TASK_KINDS.transcriptErased }, async (erased) => {
      await db
        .updateTable('tasks_runs')
        .set({ is_transcript_erased: 1 })
        .where('task_id', '=', id)
        .where('thread_id', '=', erased.clear.threadID)
        .execute();
    })
    .with({ kind: TASK_KINDS.asked }, async (asked) => {
      const task = await readTaskRow(db, asked.clear.taskID);

      if (task === undefined) {
        return;
      }

      const open = await db
        .selectFrom('tasks_asks')
        .select('message_keys')
        .where('run_id', '=', id)
        .where('asked', '=', asked.clear.asked)
        .executeTakeFirst();

      const earlier = open === undefined ? [] : parseAskKeys(open.message_keys);

      const keys = {
        message_keys: JSON.stringify([...earlier, asked.clear.messageKey]),
        asked_seq: event.seq,
      };

      await db
        .insertInto('tasks_asks')
        .values({
          run_id: id,
          task_id: asked.clear.taskID,
          asked: asked.clear.asked,
          ...keys,
          since_ms: event.atMs,
        })
        .onConflict((conflict) => conflict.doUpdateSet(keys))
        .execute();

      await setRun(db, id, { last_active_at_ms: event.atMs });
    })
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
    .with({ kind: TASK_KINDS.cardSet }, (set) => applyCardSet(db, event, set.clear.card))
    .with({ kind: TASK_KINDS.runRenewed }, (renewed) => applyRunRenewed(db, id, renewed.clear))
    .with({ kind: TASK_KINDS.changeWaits }, async (waits) => {
      const pending = {
        event_id: event.eventID,
        fields: JSON.stringify(waits.clear.fields),
        definition: JSON.stringify(waits.clear.definition),
        cause: JSON.stringify(waits.clear.cause),
        actor_id: event.actorID,
        undoes: waits.clear.undoes,
        since_ms: event.atMs,
      };

      await db
        .insertInto('tasks_pending')
        .values({ task_id: id, ...pending })
        .onConflict((conflict) => conflict.column('task_id').doUpdateSet(pending))
        .execute();
    })
    .with({ kind: TASK_KINDS.changeDropped }, async () => {
      await db.deleteFrom('tasks_pending').where('task_id', '=', id).execute();
    })
    .with({ kind: TASK_KINDS.starterFreed }, () => setRun(db, id, { is_unawaited: 1 }))
    .with({ kind: TASK_KINDS.messageUnwoken }, async (unwoken) => {
      await db
        .insertInto('tasks_unwoken')
        .values({ message_id: unwoken.clear.messageID, event_id: event.eventID, task_id: id })
        .execute();
    })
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
      card: 'none',
      card_since_ms: event.atMs,
      started_by: created.startedBy[0] ?? null,
    })
    .execute();

  for (const [depth, ancestorID] of created.startedBy.entries()) {
    await db
      .insertInto('tasks_ancestors')
      .values({ task_id: taskID, ancestor_id: ancestorID, depth })
      .execute();
  }

  await insertChange(db, event, {
    kind: 'scheduled',
    isOnTrigger: created.definition.startsOn !== null,
    definitionEventID: event.eventID,
    before: null,
  });
}

interface Change {
  readonly kind: TaskChangeRow['kind'];
  readonly isOnTrigger: boolean;
  readonly definitionEventID: string;
  readonly before: Pick<TaskItemRow, 'definition_event_id' | 'definition'> | null;

  // Who made it, where that isn't whoever wrote the event.
  readonly actorID?: string;
}

async function insertChange(db: TasksDb, event: EventEnvelope, change: Change): Promise<void> {
  await db
    .insertInto('tasks_changes')
    .values({
      change_id: event.eventID,
      seq: event.seq,
      task_id: event.subject.id,
      kind: change.kind,
      actor_id: change.actorID ?? event.actorID,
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
  });

  await insertChange(db, event, {
    kind: 'changed',
    isOnTrigger: definition.startsOn !== null || hasTrigger(before),
    definitionEventID: event.eventID,
    before,
    actorID: changed.askedBy ?? event.actorID,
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
      card: 'none',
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
      limit_turns: opened.limits.turns,
      limit_dollars: opened.limits.dollars,
      used_turns: 0,
      used_dollars: 0,
      limit_meter: null,
      reply_event_id: null,
      reply_seq: null,
      failure_event_id: null,
      opened_seq: event.seq,
      opened_at_ms: event.atMs,
      ended_at_ms: null,
      last_active_at_ms: event.atMs,
      started_on: opened.startedBy?.on ?? null,
      due_at_ms: opened.startedBy?.dueAtMs ?? null,
      is_late: opened.startedBy?.isLate === true ? 1 : 0,
      has_unheard: 0,
      is_card_held: opened.isCardHeld ? 1 : 0,
      is_unawaited: 0,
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
  await db.deleteFrom('tasks_pending').where('task_id', '=', taskID).execute();

  if (state === 'stopped' && before !== undefined) {
    await insertChange(db, event, {
      kind: 'removed',
      isOnTrigger: hasTrigger(before),
      definitionEventID: before.definition_event_id,
      before,
    });
  }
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

// Once the user answered, no run waits for the card any more.
async function applyCardSet(db: TasksDb, event: EventEnvelope, card: TaskCard): Promise<void> {
  const taskID = event.subject.id;

  await setTask(db, taskID, { card, card_since_ms: event.atMs });

  if (card !== 'waiting') {
    await db
      .updateTable('tasks_runs')
      .set({ is_card_held: 0 })
      .where('task_id', '=', taskID)
      .execute();
  }
}

async function applyRunRenewed(
  db: TasksDb,
  runID: string,
  renewed: ClearOf<typeof TASK_KINDS.runRenewed>,
): Promise<void> {
  const task = await readTaskRow(db, renewed.taskID);

  if (task !== undefined) {
    await setRun(db, runID, {
      definition_event_id: task.definition_event_id,
      definition: task.definition,
      limit_turns: renewed.limits.turns,
      limit_dollars: renewed.limits.dollars,
      limit_meter: null,
    });
  }
}

async function forgetWorkEvent(db: TasksDb, event: EventEnvelope): Promise<void> {
  if (event.kind === TASK_KINDS.messageUnwoken) {
    await db.deleteFrom('tasks_unwoken').where('event_id', '=', event.eventID).execute();
  }

  if (event.kind !== TASK_KINDS.created) {
    return;
  }

  for (const table of TABLES) {
    await db.deleteFrom(table).where('task_id', '=', event.subject.id).execute();
  }
}
