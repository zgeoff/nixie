import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { WAKE_KINDS } from '../constants.ts';
import type { WakesTables } from '../types.ts';

const setSchema = z.object({
  source: z.string(),
  threadID: z.string(),
  sinceMs: z.int(),
  untilMs: z.int().nullable(),
  windowMs: z.int(),
});

const wokeSchema = z.object({ atMs: z.int() });

// The live rules. What a rule matches stays sealed in its event, because it can hold an address.
export const WAKES_PROJECTION: Projection<WakesTables> = {
  name: 'wake-rules',
  version: '1',
  kinds: Object.values(WAKE_KINDS),
  reset: async (db) => {
    await db.deleteFrom('wakes_rules').execute();
  },
  apply: async (db, event) => {
    const ruleID = event.subject.id;

    if (event.kind === WAKE_KINDS.ended) {
      await db.deleteFrom('wakes_rules').where('rule_id', '=', ruleID).execute();

      return;
    }

    if (event.kind === WAKE_KINDS.woke) {
      await db
        .updateTable('wakes_rules')
        .set({ last_wake_at_ms: wokeSchema.parse(event.clear).atMs })
        .where('rule_id', '=', ruleID)
        .execute();

      return;
    }

    const rule = setSchema.parse(event.clear);

    const row = {
      event_id: event.eventID,
      source: rule.source,
      thread_id: rule.threadID,
      since_ms: rule.sinceMs,
      until_ms: rule.untilMs,
      window_ms: rule.windowMs,
    };

    await db
      .insertInto('wakes_rules')
      .values({ rule_id: ruleID, ...row, last_wake_at_ms: null })
      .onConflict((conflict) => conflict.column('rule_id').doUpdateSet(row))
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('wakes_rules').where('event_id', '=', event.eventID).execute();
  },
};
