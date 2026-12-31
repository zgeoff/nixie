import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { WAIT_KINDS } from '../constants.ts';
import type { ThreadsTables } from '../types.ts';
import { parseWaitClear } from './parse-wait-clear.ts';

// Forgetting a wait leaves its clear fields for cleanup and prevents it from firing.
// Forgetting an item named in the match leaves the wait and its match intact.
export const WAITS_PROJECTION: Projection<ThreadsTables> = {
  name: 'waits',
  version: 7,
  kinds: Object.values(WAIT_KINDS),
  reset: async (db) => {
    await db.deleteFrom('threads_heard').execute();
    await db.deleteFrom('threads_waits').execute();
  },
  apply: (db, event) => writeWaitEvent(db, event),

  forget: async (db, event, isReplaying) => {
    if (isReplaying === true) {
      await writeWaitEvent(db, event);
    }

    if (event.kind === WAIT_KINDS.set) {
      await db
        .updateTable('threads_waits')
        .set({ is_forgotten: 1 })
        .where('event_id', '=', event.eventID)
        .execute();
    }
  },
};

async function writeWaitEvent(db: Transaction<ThreadsTables>, event: EventEnvelope): Promise<void> {
  const waitID = event.subject.id;

  await match(parseWaitClear(event.kind, event.clear))
    .with({ kind: WAIT_KINDS.set }, async (parsed) => {
      const clear = parsed.clear;

      const row = {
        event_id: event.eventID,
        owner: clear.owner,
        feature: clear.feature,
        key: clear.key,
        thread_id: clear.threadID,
        trigger_name: clear.on,
        kind: clear.kind,
        operations: clear.operations === null ? null : JSON.stringify(clear.operations),
        ceiling_kind: clear.ceiling?.kind ?? null,
        ceiling_withheld: JSON.stringify(clear.ceiling?.withheld ?? []),
        only_uses: JSON.stringify(clear.onlyUses),
        cause: JSON.stringify(clear.cause),
        since_ms: clear.sinceMs,
        until_ms: clear.untilMs,
        window_ms: clear.windowMs,

        // What the wait asks for now is new, so whatever broke it may not.
        broken: null,
        target_id: clear.targetID ?? null,
        agent_id: clear.agentID ?? null,
        set_by: clear.setBy ?? null,
        is_forgotten: 0 as const,
        imported_brief_id: null,
      };

      await db
        .insertInto('threads_waits')
        .values({
          wait_id: waitID,
          ...row,
          last_wake_at_ms: null,
          last_wake_set_at_ms: null,
          gone_since_ms: null,
        })
        .onConflict((conflict) => conflict.column('wait_id').doUpdateSet(row))
        .execute();
    })
    .with({ kind: WAIT_KINDS.heard }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .insertInto('threads_heard')
        .values({ wait_id: waitID, key_digest: clear.keyDigest })
        .onConflict((conflict) => conflict.doNothing())
        .execute();

      if (clear.wakeAtMs !== null) {
        await db
          .updateTable('threads_waits')
          .set({ last_wake_at_ms: clear.wakeAtMs, last_wake_set_at_ms: event.atMs })
          .where('wait_id', '=', waitID)
          .execute();
      }
    })
    .with({ kind: WAIT_KINDS.gone }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .updateTable('threads_waits')
        .set({ gone_since_ms: clear.goneSinceMs })
        .where('wait_id', '=', waitID)
        .execute();

      // A source that comes back mends what its going broke.
      if (clear.goneSinceMs === null) {
        await db
          .updateTable('threads_waits')
          .set({ broken: null })
          .where('wait_id', '=', waitID)
          .where('broken', '=', 'source-gone')
          .execute();
      }
    })
    .with({ kind: WAIT_KINDS.broken }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .updateTable('threads_waits')
        .set({ broken: clear.reason })
        .where('wait_id', '=', waitID)
        .execute();
    })
    .with({ kind: WAIT_KINDS.untilSet }, async (parsed) => {
      const clear = parsed.clear;

      await db
        .updateTable('threads_waits')
        .set({ until_ms: clear.untilMs })
        .where('wait_id', '=', waitID)
        .execute();
    })
    .with({ kind: WAIT_KINDS.imported }, async (imported) => {
      const clear = imported.clear;

      await db
        .updateTable('threads_waits')
        .set({
          owner: 'thread',
          feature: 'threads',
          thread_id: clear.inboxID,
          kind: clear.kind,
          operations: null,
          ceiling_kind: null,
          ceiling_withheld: '[]',
          only_uses: '[]',
          cause: JSON.stringify(clear.cause),
          imported_brief_id: clear.briefID,
        })
        .where('wait_id', '=', waitID)
        .execute();
    })
    .with({ kind: WAIT_KINDS.ended }, async () => {
      await db.deleteFrom('threads_heard').where('wait_id', '=', waitID).execute();
      await db.deleteFrom('threads_waits').where('wait_id', '=', waitID).execute();
    })
    .exhaustive();
}
