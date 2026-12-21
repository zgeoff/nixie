import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import type { z } from 'zod';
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

  // A rebuild feeds an erased event here alone, so this writes what apply would have. A live forget
  // finds apply's work done, and the thread may have moved on since, so it changes no thread.
  forget: async (db, event) => {
    const message = await db
      .selectFrom('threads_messages')
      .select('state')
      .where('message_id', '=', event.subject.id)
      .executeTakeFirst();

    if (event.kind === THREAD_KINDS.delivered || event.kind === THREAD_KINDS.said) {
      if (message === undefined) {
        await writeThreadEvent(db, event);
      }

      await db
        .updateTable('threads_messages')
        .set({ wakes: 0, is_forgotten: 1 })
        .where('event_id', '=', event.eventID)
        .execute();
    }

    if (event.kind === THREAD_KINDS.dropped && message?.state !== 'dropped') {
      await writeThreadEvent(db, event);
    }
  },
};

async function writeThreadEvent(
  db: Transaction<ThreadsTables>,
  event: EventEnvelope,
): Promise<void> {
  const id = event.subject.id;

  await match(event.kind)
    .with(THREAD_KINDS.opened, async () => {
      const clear = THREAD_SCHEMAS.opened.parse(event.clear);

      await db
        .insertInto('threads_threads')
        .values({
          thread_id: id,
          feature: clear.feature,
          kind: clear.kind,
          cause: JSON.stringify(clear.cause),
          started_by: clear.startedBy,
          withheld: JSON.stringify(clear.withheld),
          inherited_uses: JSON.stringify(clear.inheritedUses),
          state: 'open',
          run_type: null,
          run_id: null,
          operations: null,
          only_uses: '[]',
          epoch: 0,
          is_stepping: 0,
          is_interrupted: 0,
          next_at_ms: null,
          wakes_in_row: 0,
          wakes_in_row_from: null,
          woken_by: null,
        })
        .execute();
    })
    .with(THREAD_KINDS.runBegan, async () => {
      const clear = THREAD_SCHEMAS.runBegan.parse(event.clear);

      await db
        .updateTable('threads_threads')
        .set((eb) => ({
          state: 'open',
          run_type: clear.run.type,
          run_id: clear.run.id,
          operations: clear.operations === null ? null : JSON.stringify(clear.operations),
          only_uses: JSON.stringify(clear.onlyUses),
          epoch: eb('epoch', '+', 1),
          is_stepping: 0,
          is_interrupted: 0,
          next_at_ms: null,
          woken_by: null,
        }))
        .where('thread_id', '=', id)
        .execute();

      await writeReleased(db, id);
    })
    .with(THREAD_KINDS.finished, async () => {
      const clear = THREAD_SCHEMAS.finished.parse(event.clear);

      await db
        .updateTable('threads_threads')
        .set((eb) => ({
          state: clear.state,
          run_type: null,
          run_id: null,
          operations: null,
          only_uses: '[]',
          epoch: eb('epoch', '+', 1),
          is_stepping: 0,
          is_interrupted: 0,
          next_at_ms: null,
          woken_by: null,
        }))
        .where('thread_id', '=', id)
        .execute();

      await writeReleased(db, id);

      // An ended thread takes nothing, so news that a window still holds for later is dropped. A
      // forget clears wakes, so a rebuild matches the live drop only by the time.
      if (clear.state === 'ended') {
        await db
          .updateTable('threads_messages')
          .set({ state: 'dropped' })
          .where('thread_id', '=', id)
          .where('state', '=', 'unread')
          .where('wakes_at_ms', '>', event.atMs)
          .execute();
      }
    })
    .with(THREAD_KINDS.interrupted, async () => {
      await db
        .updateTable('threads_threads')
        .set({ is_interrupted: 1 })
        .where('thread_id', '=', id)
        .execute();
    })
    .with(THREAD_KINDS.awaited, async () => {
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
    })
    .with(THREAD_KINDS.delivered, () => writeDelivered(db, event))
    .with(THREAD_KINDS.said, async () => {
      const clear = THREAD_SCHEMAS.said.parse(event.clear);

      await writeMessageRow(db, event, {
        ...clear,
        type: 'threads.text',
        keyDigest: id,
        from: { kind: 'self', id: clear.threadID, actionID: null },
        wakes: false,
        wakesAtMs: 0,
        asks: false,
        answers: null,
        wakesInRow: 0,
        actionID: null,
        state: 'taken',
      });
    })
    .with(THREAD_KINDS.stepWoken, async () => {
      const clear = THREAD_SCHEMAS.stepWoken.parse(event.clear);

      await db
        .updateTable('threads_threads')
        .set({
          wakes_in_row: clear.wakesInRow,
          wakes_in_row_from: clear.messageID,
          woken_by: clear.type,
        })
        .where('thread_id', '=', id)
        .execute();
    })
    .with(THREAD_KINDS.taken, async () => {
      const clear = THREAD_SCHEMAS.taken.parse(event.clear);

      await db
        .updateTable('threads_messages')
        .set({ state: 'taken' })
        .where('message_id', 'in', clear.messageIDs)
        .execute();

      await db
        .updateTable('threads_threads')
        .set({ is_stepping: 1, next_at_ms: null })
        .where('thread_id', '=', id)
        .execute();
    })
    .with(THREAD_KINDS.dropped, async () => {
      await db
        .updateTable('threads_messages')
        .set({ state: 'dropped' })
        .where('message_id', '=', id)
        .execute();

      // The step has the result from its own action now. It may be all that woke the step, so from
      // here a restart runs the thread again, as after a take.
      await db
        .updateTable('threads_threads')
        .set({ is_stepping: 1 })
        .where('thread_id', 'in', (eb) =>
          eb.selectFrom('threads_messages').select('thread_id').where('message_id', '=', id),
        )
        .execute();
    })
    .with(THREAD_KINDS.stepEnded, async () => {
      const clear = THREAD_SCHEMAS.stepEnded.parse(event.clear);

      await db
        .updateTable('threads_threads')
        .set({
          is_stepping: 0,
          next_at_ms: clear.nextAtMs,
          woken_by: null,
          ...(clear.heardInterrupt ? { is_interrupted: 0 } : {}),
        })
        .where('thread_id', '=', id)
        .execute();

      await writeReleased(db, id);
    })
    .otherwise(() => Promise.resolve());
}

// No step of the last run repeats a call for what was held now, so the thread hears it as a
// message.
async function writeReleased(db: Transaction<ThreadsTables>, threadID: string): Promise<void> {
  await db
    .updateTable('threads_messages')
    .set({ state: 'unread' })
    .where('thread_id', '=', threadID)
    .where('state', '=', 'held')
    .execute();
}

async function writeDelivered(db: Transaction<ThreadsTables>, event: EventEnvelope): Promise<void> {
  const { isHeld, isForUser, ...clear } = THREAD_SCHEMAS.delivered.parse(event.clear);
  const unread = isHeld ? 'held' : 'unread';

  await writeMessageRow(db, event, { ...clear, state: isForUser ? 'shown' : unread });

  // The step that acted runs again, after a crash too, and hears the result when it repeats the call.
  if (isHeld) {
    await db
      .updateTable('threads_threads')
      .set({ is_stepping: 1 })
      .where('thread_id', '=', clear.threadID)
      .execute();
  }

  if (clear.answers !== null) {
    await db
      .updateTable('threads_messages')
      .set({ is_answered: 1 })
      .where('message_id', '=', clear.answers)
      .execute();
  }
}

type MessageFacts = Omit<
  z.infer<typeof THREAD_SCHEMAS.delivered>,
  'from' | 'isHeld' | 'isForUser'
> & {
  readonly from: {
    readonly kind: ThreadsTables['threads_messages']['from_kind'];
    readonly id: string;
    readonly actionID: string | null;
  };
  readonly state: ThreadsTables['threads_messages']['state'];
};

async function writeMessageRow(
  db: Transaction<ThreadsTables>,
  event: EventEnvelope,
  facts: MessageFacts,
): Promise<void> {
  await db
    .insertInto('threads_messages')
    .values({
      message_id: event.subject.id,
      event_id: event.eventID,
      seq: event.seq,
      thread_id: facts.threadID,
      type: facts.type,
      sender: facts.sender,
      sender_key: facts.keyDigest,
      from_kind: facts.from.kind,
      from_id: facts.from.id,
      from_action_id: facts.from.actionID,
      wakes: facts.wakes ? 1 : 0,
      wakes_at_ms: facts.wakesAtMs,
      asks: facts.asks ? 1 : 0,
      answers: facts.answers,
      is_answered: 0,
      wakes_in_row: facts.wakesInRow,
      state: facts.state,
      action_id: facts.actionID,
      at_ms: event.atMs,
      copies: JSON.stringify(
        event.references
          .filter((reference) => reference.role === 'copies')
          .map((reference) => ({ type: reference.target.type, id: reference.target.id })),
      ),
      is_forgotten: 0,
    })

    // A live forget finds the row there.
    .onConflict((conflict) => conflict.column('message_id').doNothing())
    .execute();
}
