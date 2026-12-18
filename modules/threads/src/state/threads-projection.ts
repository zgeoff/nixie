import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { THREAD_KINDS } from '../constants.ts';
import type { ThreadsTables } from '../types.ts';
import { THREAD_SCHEMAS } from './thread-schemas.ts';

// Every row comes from an event's clear fields. A forget erases what a message says, and the thread
// still knows that it came, but a message with nothing to say starts no step.
export const THREADS_PROJECTION: Projection<ThreadsTables> = {
  name: 'threads',
  version: '1',
  kinds: Object.values(THREAD_KINDS),
  reset: async (db) => {
    await db.deleteFrom('threads_awaited').execute();
    await db.deleteFrom('threads_messages').execute();
    await db.deleteFrom('threads_threads').execute();
  },
  apply: (db, event) => writeThreadEvent(db, event),
  forget: async (db, event) => {
    await db
      .updateTable('threads_messages')
      .set({ wakes: 0 })
      .where('event_id', '=', event.eventID)
      .execute();
  },
};

async function writeThreadEvent(
  db: Transaction<ThreadsTables>,
  event: EventEnvelope,
): Promise<void> {
  const id = event.subject.id;

  if (event.kind === THREAD_KINDS.opened) {
    const clear = THREAD_SCHEMAS.opened.parse(event.clear);

    await db
      .insertInto('threads_threads')
      .values({
        thread_id: id,
        feature: clear.feature,
        kind: clear.kind,
        cause: JSON.stringify(clear.cause),
        started_by: clear.startedBy,
        state: 'open',
        run_type: null,
        run_id: null,
        operations: null,
        epoch: 0,
        is_stepping: 0,
        next_at_ms: null,
        exchange: 0,
      })
      .execute();

    return;
  }

  if (event.kind === THREAD_KINDS.runBegan) {
    const clear = THREAD_SCHEMAS.runBegan.parse(event.clear);

    await db
      .updateTable('threads_threads')
      .set((eb) => ({
        state: 'open',
        run_type: clear.run.type,
        run_id: clear.run.id,
        operations: clear.operations === null ? null : JSON.stringify(clear.operations),
        epoch: eb('epoch', '+', 1),
        is_stepping: 0,
        next_at_ms: null,
      }))
      .where('thread_id', '=', id)
      .execute();

    await writeReleased(db, id);

    return;
  }

  if (event.kind === THREAD_KINDS.awaited) {
    const clear = THREAD_SCHEMAS.awaited.parse(event.clear);

    await db
      .insertInto('threads_awaited')
      .values(clear.actionIDs.map((actionID) => ({ action_id: actionID })))
      .onConflict((conflict) => conflict.doNothing())
      .execute();

    await db
      .updateTable('threads_messages')
      .set({ state: 'unread' })
      .where('state', '=', 'held')
      .where('action_id', 'in', clear.actionIDs)
      .execute();

    return;
  }

  if (event.kind === THREAD_KINDS.runEnded) {
    const clear = THREAD_SCHEMAS.runEnded.parse(event.clear);

    await db
      .updateTable('threads_threads')
      .set((eb) => ({
        state: clear.state,
        run_type: null,
        run_id: null,
        operations: null,
        epoch: eb('epoch', '+', 1),
        is_stepping: 0,
        next_at_ms: null,
      }))
      .where('thread_id', '=', id)
      .execute();

    await writeReleased(db, id);

    return;
  }

  if (event.kind === THREAD_KINDS.delivered) {
    await writeDelivered(db, event);

    return;
  }

  if (event.kind === THREAD_KINDS.taken) {
    const clear = THREAD_SCHEMAS.taken.parse(event.clear);

    await db
      .updateTable('threads_messages')
      .set({ state: 'taken' })
      .where('message_id', 'in', clear.messageIDs)
      .execute();

    await db
      .updateTable('threads_threads')
      .set({ is_stepping: 1, next_at_ms: null, exchange: clear.exchange })
      .where('thread_id', '=', id)
      .execute();

    return;
  }

  if (event.kind === THREAD_KINDS.dropped) {
    await db
      .updateTable('threads_messages')
      .set({ state: 'dropped' })
      .where('message_id', '=', id)
      .execute();

    return;
  }

  const clear = THREAD_SCHEMAS.stepEnded.parse(event.clear);

  await db
    .updateTable('threads_threads')
    .set({ is_stepping: 0, next_at_ms: clear.nextAtMs })
    .where('thread_id', '=', id)
    .execute();
}

// No step of the last run repeats a call now, so what was held for one reaches the thread.
async function writeReleased(db: Transaction<ThreadsTables>, threadID: string): Promise<void> {
  await db
    .updateTable('threads_messages')
    .set({ state: 'unread' })
    .where('thread_id', '=', threadID)
    .where('state', '=', 'held')
    .execute();
}

async function writeDelivered(db: Transaction<ThreadsTables>, event: EventEnvelope): Promise<void> {
  const clear = THREAD_SCHEMAS.delivered.parse(event.clear);

  await db
    .insertInto('threads_messages')
    .values({
      message_id: event.subject.id,
      event_id: event.eventID,
      seq: event.seq,
      thread_id: clear.threadID,
      type: clear.type,
      sender: clear.sender,
      sender_key: clear.key,
      from_kind: clear.from.kind,
      from_id: clear.from.id,
      from_action_id: clear.from.actionID,
      wakes: clear.wakes ? 1 : 0,
      wakes_at_ms: clear.wakesAtMs,
      asks: clear.asks ? 1 : 0,
      answers: clear.answers,
      is_answered: 0,
      exchange: clear.exchange,
      state: clear.isHeld ? 'held' : 'unread',
      action_id: clear.actionID,
      at_ms: event.atMs,
    })
    .execute();

  if (clear.answers !== null) {
    await db
      .updateTable('threads_messages')
      .set({ is_answered: 1 })
      .where('message_id', '=', clear.answers)
      .execute();
  }
}
