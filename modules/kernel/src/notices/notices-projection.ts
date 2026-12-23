import { parseStored } from '@heynixie/events';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import type { EventEnvelope, Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { NOTICE_SCHEMAS } from './notice-schemas.ts';

// Each row comes from clear fields, which an erase keeps, so a rebuild takes an erased wait as apply
// took it live. A wait the row already counts changes nothing.
export const NOTICES_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-notices',
  version: 4,
  kinds: [
    'kernel.notice-queued',
    'kernel.notice-waiting',
    'kernel.notice-delivered',
    'kernel.notice-dropped',
  ],
  reset: async (db) => {
    await db.deleteFrom('kernel_notices').execute();
  },
  apply: (db, event) => writeNoticeEvent(db, event),
  forget: (db, envelope) => writeNoticeEvent(db, envelope),
};

async function writeNoticeEvent(
  db: Transaction<KernelTables>,
  event: EventEnvelope,
): Promise<void> {
  const noticeID = event.subject.id;

  await match(event.kind)
    .with('kernel.notice-queued', async () => {
      const clear = parseStored(event.kind, NOTICE_SCHEMAS.queuedClear, event.clear);

      await db
        .insertInto('kernel_notices')
        .values({
          notice_id: noticeID,
          action_id: clear.actionID,
          state: 'pending',
          attempts: 0,
          next_attempt_at_ms: clear.dueAtMs ?? event.atMs,
          last_reason: null,
          queued_event_id: event.eventID,
        })
        .onConflict((conflict) => conflict.column('notice_id').doNothing())
        .execute();
    })
    .with('kernel.notice-waiting', async () => {
      const clear = parseStored(event.kind, NOTICE_SCHEMAS.waitingClear, event.clear);

      await db
        .updateTable('kernel_notices')
        .set({
          attempts: clear.attempts,
          next_attempt_at_ms: clear.nextAttemptAtMs,
          last_reason: null,
        })
        .where('notice_id', '=', noticeID)
        .where('attempts', '<', clear.attempts)
        .execute();
    })
    .with('kernel.notice-delivered', async () => {
      const clear = parseStored(event.kind, NOTICE_SCHEMAS.deliveredClear, event.clear);

      await db
        .updateTable('kernel_notices')
        .set({ state: 'delivered', attempts: clear.attempts })
        .where('notice_id', '=', noticeID)
        .execute();
    })
    .with('kernel.notice-dropped', async () => {
      const clear = parseStored(event.kind, NOTICE_SCHEMAS.droppedClear, event.clear);

      await db
        .updateTable('kernel_notices')
        .set({ state: 'dropped', last_reason: clear.reason })
        .where('notice_id', '=', noticeID)
        .execute();
    })
    .otherwise(() => {
      throw new Error(`the notices projection does not take ${event.kind}`);
    });
}
