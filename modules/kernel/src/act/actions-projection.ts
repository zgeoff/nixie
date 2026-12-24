import type { Transaction } from 'kysely';
import type { EventEnvelope, Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import {
  ACTION_DESCRIBED,
  ACTION_EDITED,
  ACTION_RULED,
  ACTION_SETTLED,
  ACTION_STARTED,
  PRIVATE_OPENED,
} from './constants.ts';
import { parseActionClear } from './parse-action-clear.ts';

// Each table row comes from an event's clear fields, which an erasure keeps, so a forget writes what
// apply wrote, a rebuild after an erasure gives the same rows, and no row holds the user's words.
export const ACTIONS_PROJECTION: Projection<KernelTables> = {
  name: 'actions',

  // A new version makes the next start read every action again. On a busy machine that took 28
  // seconds for a store of 42,598 events, where a plain start took 1.2.
  version: 16,
  kinds: [
    ACTION_STARTED,
    ACTION_RULED,
    ACTION_SETTLED,
    ACTION_EDITED,
    ACTION_DESCRIBED,
    PRIVATE_OPENED,
  ],
  reset: async (db) => {
    await db.deleteFrom('kernel_action_reads').execute();
    await db.deleteFrom('kernel_action_sources').execute();
    await db.deleteFrom('kernel_action_causes').execute();
    await db.deleteFrom('kernel_private_subjects').execute();
    await db.deleteFrom('kernel_rulings').execute();
    await db.deleteFrom('kernel_actions').execute();
  },
  apply: (db, event) => writeActionEvent(db, event),
  forget: async (db, envelope) => {
    await writeActionEvent(db, envelope);

    if (envelope.kind === ACTION_SETTLED) {
      await db
        .updateTable('kernel_actions')
        .set({ holds_result: 0 })
        .where('settled_event_id', '=', envelope.eventID)
        .execute();
    }
  },
};

async function writeActionEvent(
  db: Transaction<KernelTables>,
  event: EventEnvelope,
): Promise<void> {
  if (event.kind === ACTION_STARTED) {
    const clear = parseActionClear(ACTION_STARTED, event.clear);

    await db
      .insertInto('kernel_actions')
      .values({
        action_id: event.subject.id,
        short_id: event.shortID ?? event.subject.id,
        operation: clear.operation,
        actor_id: clear.actorID,
        cause: JSON.stringify(clear.cause),
        input_digest: clear.inputDigest,
        asked_at_ms: clear.askedAtMs,
        state: 'preparing',
        once_key: clear.once ?? null,
        started_event_id: event.eventID,
        started_seq: event.seq,
        reach_event_id: null,
        settled_event_id: null,
        settled_at_ms: null,
        settled_seq: null,
        routine: clear.routine === true ? 1 : 0,
        input_event_id: null,
        described_event_id: null,
        is_summary_private: 0,
        holds_result: 0,
        has_private_line: 0,
        private_opened_at_ms: null,
      })
      .onConflict((conflict) => conflict.column('action_id').doNothing())
      .execute();

    if (clear.cause.length > 0) {
      await db
        .insertInto('kernel_action_causes')
        .values(
          clear.cause.map((ref) => ({
            action_id: event.subject.id,
            subject_type: ref.type,
            subject_id: ref.id,
          })),
        )
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    }

    return;
  }

  if (event.kind === ACTION_EDITED) {
    await db
      .updateTable('kernel_actions')
      .set({
        input_event_id: event.eventID,
        ...(parseActionClear(ACTION_EDITED, event.clear).hasPrivateLine === true
          ? { has_private_line: 1 }
          : {}),
      })
      .where('action_id', '=', event.subject.id)
      .execute();

    return;
  }

  if (event.kind === ACTION_DESCRIBED) {
    const clear = parseActionClear(ACTION_DESCRIBED, event.clear);

    await db
      .updateTable('kernel_actions')
      .set({
        described_event_id: event.eventID,
        is_summary_private: clear.isPrivate === true ? 1 : 0,
        ...(clear.hasPrivateLine === true ? { has_private_line: 1 } : {}),
      })
      .where('action_id', '=', event.subject.id)
      .execute();

    if (clear.touched !== undefined && clear.touched.length > 0) {
      await db
        .insertInto('kernel_private_subjects')
        .values(
          clear.touched.map((subject) => ({
            action_id: event.subject.id,
            subject_type: subject.type,
            subject_id: subject.id,
          })),
        )
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    }

    return;
  }

  if (event.kind === PRIVATE_OPENED) {
    await db
      .updateTable('kernel_actions')
      .set({ private_opened_at_ms: event.atMs })
      .where('action_id', '=', event.subject.id)
      .execute();

    return;
  }

  if (event.kind === ACTION_RULED) {
    const clear = parseActionClear(ACTION_RULED, event.clear);

    await db
      .insertInto('kernel_rulings')
      .values({
        action_id: event.subject.id,
        position: clear.position,
        check: clear.check,
        phase: clear.phase,
        ruling: clear.ruling,
        at_ms: event.atMs,
        event_id: event.eventID,
      })
      .onConflict((conflict) => conflict.columns(['action_id', 'position']).doNothing())
      .execute();

    return;
  }

  const clear = parseActionClear(ACTION_SETTLED, event.clear);

  await db
    .updateTable('kernel_actions')
    .set({
      state: clear.state,
      settled_event_id: event.eventID,
      settled_at_ms: event.atMs,
      settled_seq: event.seq,
      routine: clear.routine === true || clear.freesKey === true ? 1 : 0,
      holds_result: clear.routine === true ? 0 : 1,
      ...(clear.freesKey === true ? { once_key: null } : {}),
      ...(clear.reach === undefined ? {} : { reach_event_id: event.eventID }),
    })
    .where('action_id', '=', event.subject.id)
    .execute();

  if (clear.reads.length > 0) {
    await db
      .insertInto('kernel_action_reads')
      .values(
        clear.reads.map((read) => ({
          action_id: event.subject.id,
          subject_type: read.type,
          subject_id: read.id,
        })),
      )
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }

  // A refusal or a failure can quote anything the action read.
  const quoted = clear.state === 'refused' || clear.state === 'failed' ? clear.reads : [];

  // One insert of both can pass the store's limit on values.
  const batches = [clear.sources ?? [], quoted].filter((batch) => batch.length > 0);

  for (const sources of batches) {
    await db
      .insertInto('kernel_action_sources')
      .values(
        sources.map((source) => ({
          action_id: event.subject.id,
          subject_type: source.type,
          subject_id: source.id,
        })),
      )
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}
