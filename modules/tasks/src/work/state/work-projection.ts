import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import type { TasksTables } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { parseWorkEvent } from './parse-work-event.ts';

// Each task and each of its runs. A forgotten task's rows go with the event that created it.
export const WORK_PROJECTION: Projection<TasksTables> = {
  name: 'work',
  version: '1',
  kinds: Object.values(TASK_KINDS),
  reset: async (db) => {
    await db.deleteFrom('tasks_runs').execute();
    await db.deleteFrom('tasks_tasks').execute();
  },
  apply: applyWorkEvent,
  forget: forgetWorkEvent,
};

type TasksDb = Transaction<TasksTables>;

async function applyWorkEvent(db: TasksDb, event: EventEnvelope): Promise<void> {
  const id = event.subject.id;

  await match(parseWorkEvent(event.kind, event.clear))
    .with({ kind: TASK_KINDS.created }, async (created) => {
      const clear = created.clear;

      await db
        .insertInto('tasks_tasks')
        .values({
          task_id: id,
          created_event_id: event.eventID,
          is_ongoing: clear.isOngoing ? 1 : 0,
          actions: clear.actions === null ? null : JSON.stringify(clear.actions),
          has_persona: clear.context.persona ? 1 : 0,
          has_memory: clear.context.memory ? 1 : 0,
          limit_turns: clear.limits.turns,
          limit_dollars: clear.limits.dollars,
          created_at_ms: event.atMs,
          ending_event_id: null,
          state: 'open',
          ended_at_ms: null,
          wait_break: null,
          reply_event_id: null,
        })
        .execute();
    })
    .with({ kind: TASK_KINDS.runOpened }, (opened) => insertRun(db, event, opened.clear))
    .with({ kind: TASK_KINDS.replied }, async (replied) => {
      await db
        .updateTable('tasks_tasks')
        .set({ reply_event_id: event.eventID })
        .where('task_id', '=', id)
        .execute();

      await db
        .updateTable('tasks_runs')
        .set({ reply_event_id: event.eventID })
        .where('run_id', '=', replied.clear.runID)
        .execute();
    })
    .with({ kind: TASK_KINDS.runEnded }, (ended) => setRun(db, id, { state: ended.clear.outcome }))
    .with({ kind: TASK_KINDS.ending }, () => setTask(db, id, { ending_event_id: event.eventID }))
    .with({ kind: TASK_KINDS.ended }, (ended) =>
      setTask(db, id, { state: ended.clear.state, ended_at_ms: event.atMs }),
    )
    .with({ kind: TASK_KINDS.skipped }, { kind: TASK_KINDS.toolGone }, () => Promise.resolve())
    .with({ kind: TASK_KINDS.waitBroken }, (broken) =>
      setTask(db, id, { wait_break: broken.clear.reason }),
    )
    .with({ kind: TASK_KINDS.waitSet }, { kind: TASK_KINDS.woken }, () =>
      setTask(db, id, { wait_break: null }),
    )
    .with({ kind: TASK_KINDS.metered }, async (metered) => {
      await db
        .updateTable('tasks_runs')
        .set((eb) => ({
          used_turns: eb('used_turns', '+', metered.clear.turns),
          used_dollars: eb('used_dollars', '+', metered.clear.dollars),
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
    .exhaustive();
}

interface OpenedRun {
  readonly taskID: string;
  readonly threadID: string;
  readonly limits: { readonly turns: number | null; readonly dollars: number | null };
}

// A rebuild meets the runs of a forgotten task, whose own row is gone, and keeps none of them.
async function insertRun(db: TasksDb, event: EventEnvelope, opened: OpenedRun): Promise<void> {
  const task = await db
    .selectFrom('tasks_tasks')
    .select('task_id')
    .where('task_id', '=', opened.taskID)
    .executeTakeFirst();

  if (task === undefined) {
    return;
  }

  await db
    .insertInto('tasks_runs')
    .values({
      run_id: event.subject.id,
      task_id: opened.taskID,
      thread_id: opened.threadID,
      state: 'open',
      limit_turns: opened.limits.turns,
      limit_dollars: opened.limits.dollars,
      used_turns: 0,
      used_dollars: 0,
      limit_meter: null,
      reply_event_id: null,
      opened_seq: event.seq,
      is_transcript_erased: 0,
    })
    .execute();
}

async function setRun(
  db: TasksDb,
  runID: string,
  change: Partial<Omit<TasksTables['tasks_runs'], 'run_id'>>,
): Promise<void> {
  await db.updateTable('tasks_runs').set(change).where('run_id', '=', runID).execute();
}

async function setTask(
  db: TasksDb,
  taskID: string,
  change: Partial<Omit<TasksTables['tasks_tasks'], 'task_id'>>,
): Promise<void> {
  await db.updateTable('tasks_tasks').set(change).where('task_id', '=', taskID).execute();
}

async function forgetWorkEvent(db: TasksDb, event: EventEnvelope): Promise<void> {
  if (event.kind !== TASK_KINDS.created) {
    return;
  }

  await db.deleteFrom('tasks_runs').where('task_id', '=', event.subject.id).execute();
  await db.deleteFrom('tasks_tasks').where('task_id', '=', event.subject.id).execute();
}
