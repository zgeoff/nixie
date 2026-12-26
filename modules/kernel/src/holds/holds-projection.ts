import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import type { EventEnvelope, Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { EVERYTHING, HOLD_KINDS, RESTORED_REASON } from './constants.ts';
import { parseHoldClear } from './parse-hold-clear.ts';
import type { HoldClears } from './parse-hold-clear.ts';

export const HOLDS_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-holds',
  version: 7,
  kinds: [HOLD_KINDS.held, HOLD_KINDS.released, HOLD_KINDS.letThrough, HOLD_KINDS.restored],
  reset: async (db) => {
    await db.deleteFrom('kernel_holds').execute();
    await db.deleteFrom('kernel_let_through').execute();
    await db.deleteFrom('kernel_past_holds').execute();
    await db.deleteFrom('kernel_restored_from').execute();
  },
  apply: async (db, event) => {
    await match(event.kind)
      .with(HOLD_KINDS.held, async () => {
        const held = parseHoldClear(HOLD_KINDS.held, event.clear);

        await db
          .insertInto('kernel_holds')
          .values({
            subject_type: held.subject.type,
            subject_id: held.subject.id,
            reason: held.reason,
            since_ms: event.atMs,
          })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      })
      .with(HOLD_KINDS.released, async () => {
        const released = parseHoldClear(HOLD_KINDS.released, event.clear);

        await writePastHold(db, event, released);

        await db
          .deleteFrom('kernel_holds')
          .where('subject_type', '=', released.subject.type)
          .where('subject_id', '=', released.subject.id)
          .where('reason', '=', released.reason)
          .execute();

        if (released.subject.type === EVERYTHING.type && released.reason === RESTORED_REASON) {
          await db.deleteFrom('kernel_restored_from').execute();
        }

        const left = await db
          .selectFrom('kernel_holds')
          .select('reason')
          .where('subject_type', '=', EVERYTHING.type)
          .executeTakeFirst();

        // Letting a subject go on through a pause of all of nixie ends with that pause.
        if (left === undefined) {
          await db.deleteFrom('kernel_let_through').execute();
        }
      })
      .with(HOLD_KINDS.letThrough, async () => {
        const through = parseHoldClear(HOLD_KINDS.letThrough, event.clear);

        await db
          .insertInto('kernel_let_through')
          .values({ subject_type: through.subject.type, subject_id: through.subject.id })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      })
      .with(HOLD_KINDS.restored, async () => {
        // A copy restored over one that still waits takes its place.
        await db.deleteFrom('kernel_restored_from').execute();

        const copy = parseHoldClear(HOLD_KINDS.restored, event.clear);

        await db
          .insertInto('kernel_restored_from')
          .values({ copy_id: copy.copyID, taken_at_ms: copy.takenAtMs })
          .execute();
      })
      .otherwise(() => Promise.resolve());
  },

  // Every row comes from clear fields, so a forget never lifts a hold.
  forget: () => Promise.resolve(),
};

// Copies the standing hold with the time it ended, before its row goes.
async function writePastHold(
  db: Transaction<KernelTables>,
  event: EventEnvelope,
  released: HoldClears[typeof HOLD_KINDS.released],
): Promise<void> {
  const isRestored =
    released.subject.type === EVERYTHING.type && released.reason === RESTORED_REASON;

  const copy = isRestored
    ? await db.selectFrom('kernel_restored_from').selectAll().executeTakeFirst()
    : undefined;

  await db
    .insertInto('kernel_past_holds')
    .columns([
      'event_id',
      'subject_type',
      'subject_id',
      'since_ms',
      'until_ms',
      'copy_id',
      'taken_at_ms',
    ])
    .expression((insert) =>
      insert
        .selectFrom('kernel_holds')
        .select((select) => [
          select.val(event.eventID).as('event_id'),
          'subject_type',
          'subject_id',
          'since_ms',
          select.val(event.atMs).as('until_ms'),
          select.val(copy?.copy_id ?? null).as('copy_id'),
          select.val(copy?.taken_at_ms ?? null).as('taken_at_ms'),
        ])
        .where('subject_type', '=', released.subject.type)
        .where('subject_id', '=', released.subject.id)
        .where('reason', '=', released.reason),
    )
    .execute();
}
