import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { THREAD_KINDS } from '../constants.ts';
import type { ThreadsTables } from '../types.ts';
import { parseThreadClear } from './parse-thread-clear.ts';
import type { DeliveredClear } from './thread-schemas.ts';

// The events that each add a message.
const MESSAGE_KINDS: ReadonlySet<string> = new Set([
  THREAD_KINDS.delivered,
  THREAD_KINDS.said,
  THREAD_KINDS.heard,
]);

// Every row comes from an event's clear fields. A forget erases what a message says, and the thread
// still knows that it came, but a message with nothing to say starts no step.
export const THREADS_PROJECTION: Projection<ThreadsTables> = {
  name: 'threads',
  version: 9,
  kinds: Object.values(THREAD_KINDS),
  reset: async (db) => {
    await db.deleteFrom('threads_awaited').execute();
    await db.deleteFrom('threads_messages').execute();
    await db.deleteFrom('threads_threads').execute();
    await db.deleteFrom('threads_counted').execute();
    await db.deleteFrom('threads_restored').execute();
  },
  apply: (db, event) => writeThreadEvent(db, event),

  forget: async (db, event, isReplaying) => {
    if (isReplaying === true) {
      await writeThreadEvent(db, event);
    }

    if (MESSAGE_KINDS.has(event.kind)) {
      await db
        .updateTable('threads_messages')
        .set({ wakes: 0, is_forgotten: 1 })
        .where('event_id', '=', event.eventID)
        .execute();
    }
  },
};

async function writeThreadEvent(
  db: Transaction<ThreadsTables>,
  event: EventEnvelope,
): Promise<void> {
  const id = event.subject.id;

  await match(parseThreadClear(event.kind, event.clear))
    .with({ kind: THREAD_KINDS.imported }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .updateTable('threads_threads')
        .set((eb) => ({
          feature: clear.feature,
          kind: clear.feature,
          cause: JSON.stringify([clear.membership]),
          state: 'open',
          started_by: null,
          withheld: '[]',
          inherited_uses: '[]',
          run_type: null,
          run_id: null,
          operations: null,
          only_uses: '[]',
          max_actions: '{}',
          followed: null,
          epoch: eb('epoch', '+', 1),
          is_stepping: 0,
          is_interrupted: 0,
          next_at_ms: null,
          is_turn_open: 0,
          has_user_input: 0,
          is_turn_full: 0,
          wakes_in_row: 0,
          wakes_in_row_from: null,
          woken_by: null,
        }))
        .where('thread_id', '=', id)
        .execute();

      await db
        .updateTable('threads_messages')
        .set({ wakes: 0 })
        .where('thread_id', '=', id)
        .where('state', 'in', ['unread', 'held'])
        .execute();
    })
    .with({ kind: THREAD_KINDS.opened }, async (parsed) => {
      const clear = parsed.clear;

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
          max_actions: '{}',
          followed: clear.followed === undefined ? null : JSON.stringify(clear.followed),
          epoch: 0,
          is_stepping: 0,
          is_interrupted: 0,
          next_at_ms: null,
          is_turn_open: 0,
          has_user_input: 0,
          is_turn_full: 0,
          wakes_in_row: 0,
          wakes_in_row_from: null,
          woken_by: null,
          opened_at_ms: event.atMs,
        })
        .execute();
    })
    .with({ kind: THREAD_KINDS.runBegan }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .updateTable('threads_threads')
        .set((eb) => ({
          run_type: clear.run.type,
          run_id: clear.run.id,
          operations: clear.operations === null ? null : JSON.stringify(clear.operations),
          only_uses: JSON.stringify(clear.onlyUses),
          max_actions: JSON.stringify(clear.maxActions ?? {}),
          epoch: eb('epoch', '+', 1),
          is_stepping: 0,
          is_interrupted: 0,
          next_at_ms: null,
          is_turn_open: 0,
          has_user_input: 0,
          is_turn_full: 0,
          woken_by: null,
        }))
        .where('thread_id', '=', id)
        .execute();

      await writeReleased(db, id);
    })
    .with({ kind: THREAD_KINDS.finished }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .updateTable('threads_threads')
        .set((eb) => ({
          state: clear.state,
          run_type: null,
          run_id: null,
          operations: null,
          only_uses: '[]',
          max_actions: '{}',
          epoch: eb('epoch', '+', 1),
          is_stepping: 0,
          is_interrupted: 0,
          next_at_ms: null,
          is_turn_open: 0,
          has_user_input: 0,
          is_turn_full: 0,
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
    .with({ kind: THREAD_KINDS.interrupted }, async () => {
      await db
        .updateTable('threads_threads')
        .set({ is_interrupted: 1 })
        .where('thread_id', '=', id)
        .execute();
    })
    .with({ kind: THREAD_KINDS.awaited }, async (parsed) => {
      const clear = parsed.clear;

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
    .with({ kind: THREAD_KINDS.delivered }, (parsed) => writeDelivered(db, event, parsed.clear))
    .with({ kind: THREAD_KINDS.said }, async (parsed) => {
      const clear = parsed.clear;

      await writeMessageRow(db, event, {
        ...clear,
        type: 'threads.text',
        keyDigest: id,
        from: { kind: 'self', id: clear.threadID, actionID: null },
        wakes: false,
        wakesAtMs: 0,
        wakesInRow: 0,
        actionID: null,
        state: 'taken',
      });
    })
    .with({ kind: THREAD_KINDS.heard }, async (parsed) => {
      const clear = parsed.clear;

      await writeMessageRow(db, event, {
        threadID: clear.threadID,
        sender: clear.sender,
        type: 'threads.text',
        keyDigest: id,
        from: { kind: 'heard', id: clear.sender, actionID: null },
        wakes: false,
        wakesAtMs: 0,
        wakesInRow: 0,
        actionID: null,
        state: 'taken',
      });
    })
    .with({ kind: THREAD_KINDS.stepWoken }, async (parsed) => {
      const clear = parsed.clear;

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
    .with({ kind: THREAD_KINDS.taken }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .updateTable('threads_messages')
        .set({ state: 'taken' })
        .where('message_id', 'in', clear.messageIDs)
        .execute();

      // Keep the placeholder visible in the record without counting it as a message the
      // thread heard. Older steps recorded only messageIDs.
      if (clear.skipped !== undefined && clear.skipped.length > 0) {
        await db
          .updateTable('threads_messages')
          .set({ state: 'shown' })
          .where('thread_id', '=', id)
          .where('message_id', 'in', clear.skipped)
          .where('is_forgotten', '=', 1)
          .execute();
      }

      await db
        .updateTable('threads_threads')
        .set((eb) => ({
          is_stepping: 1,
          next_at_ms: null,
          has_user_input: eb
            .case()
            .when(
              eb.exists(
                eb
                  .selectFrom('threads_messages')
                  .select('message_id')
                  .where('message_id', 'in', clear.messageIDs)
                  .where('from_kind', '=', 'user')
                  .where('state', '=', 'taken'),
              ),
            )
            .then(1 as const)
            .else(eb.ref('has_user_input'))
            .end(),
        }))
        .where('thread_id', '=', id)
        .execute();
    })
    .with({ kind: THREAD_KINDS.dropped }, async () => {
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
    .with({ kind: THREAD_KINDS.stepEnded }, async (parsed) => {
      const clear = parsed.clear;
      const isTurnOpen = clear.isTurnOpen;

      await db
        .updateTable('threads_threads')
        .set({
          is_stepping: 0,
          next_at_ms: clear.nextAtMs,
          woken_by: null,
          is_turn_open: isTurnOpen ? 1 : 0,
          ...(isTurnOpen ? {} : { has_user_input: 0 }),
          is_turn_full: isTurnOpen && clear.isTurnFull === true ? 1 : 0,
          ...(clear.heardInterrupt ? { is_interrupted: 0 } : {}),
        })
        .where('thread_id', '=', id)
        .execute();

      await writeReleased(db, id);
    })
    .with({ kind: THREAD_KINDS.actionCounted }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .insertInto('threads_counted')
        .values(
          clear.runs.map((run) => ({
            run_type: run.type,
            run_id: run.id,
            operation: clear.operation,
            key_digest: clear.keyDigest,
            state: 'taken' as const,
          })),
        )
        .execute();
    })
    .with({ kind: THREAD_KINDS.actionSettled }, async (parsed) => {
      const clear = parsed.clear;

      for (const run of clear.runs) {
        if (clear.isKept) {
          await db
            .updateTable('threads_counted')
            .set({ state: 'kept' })
            .where('run_type', '=', run.type)
            .where('run_id', '=', run.id)
            .where('operation', '=', clear.operation)
            .where('key_digest', '=', clear.keyDigest)
            .execute();
        } else {
          await db
            .deleteFrom('threads_counted')
            .where('run_type', '=', run.type)
            .where('run_id', '=', run.id)
            .where('operation', '=', clear.operation)
            .where('key_digest', '=', clear.keyDigest)
            .execute();
        }
      }
    })
    .with({ kind: THREAD_KINDS.restored }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .insertInto('threads_restored')
        .values({
          copy_id: id,
          seq: event.seq,
          copied_at_ms: clear.copiedAtMs,
          threads: JSON.stringify(clear.threads),
        })
        .execute();
    })
    .exhaustive();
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

async function writeDelivered(
  db: Transaction<ThreadsTables>,
  event: EventEnvelope,
  delivered: DeliveredClear,
): Promise<void> {
  const { isHeld, isForUser, ...clear } = delivered;
  const unread = isHeld ? 'held' : 'unread';

  await writeMessageRow(db, event, { ...clear, state: isForUser ? 'shown' : unread });

  // A turn that takes no more messages still tries again at once for the user, and says again that it
  // is full.
  if (clear.wakes && clear.from.kind === 'user') {
    await db
      .updateTable('threads_threads')
      .set({ is_turn_full: 0 })
      .where('thread_id', '=', clear.threadID)
      .execute();
  }

  // The step that acted runs again, after a crash too, and hears the result when it repeats the call.
  if (isHeld) {
    await db
      .updateTable('threads_threads')
      .set({ is_stepping: 1 })
      .where('thread_id', '=', clear.threadID)
      .execute();
  }
}

type MessageFacts = Omit<DeliveredClear, 'from' | 'isHeld' | 'isForUser'> & {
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
      about_thread_id: facts.about ?? null,
      wakes: facts.wakes ? 1 : 0,
      delivered_wake: facts.wakes ? 1 : 0,
      wake_limit_reached: facts.wakeLimitReached === true ? 1 : 0,
      wake_chain: facts.wakeChain ?? null,
      wakes_at_ms: facts.wakesAtMs,
      wakes_in_row: facts.wakesInRow,
      state: facts.state,
      action_id: facts.actionID,
      at_ms: event.atMs,
      is_forgotten: 0,
    })

    // A live forget finds the row there.
    .onConflict((conflict) => conflict.column('message_id').doNothing())
    .execute();
}
