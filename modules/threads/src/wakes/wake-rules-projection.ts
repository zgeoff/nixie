import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { RULE_KINDS, THREAD_KINDS } from '../constants.ts';
import { THREAD_SCHEMAS } from '../state/thread-schemas.ts';
import type { ThreadsTables } from '../types.ts';

const setSchema = z.object({
  source: z.string(),
  threadID: z.string(),
  sinceMs: z.int(),
  untilMs: z.int().nullable(),
  windowMs: z.int(),
});

const wokeSchema = z.object({ atMs: z.int() });

// The live rules. What a rule matches stays sealed in its event, because it can hold an address.
export const WAKE_RULES_PROJECTION: Projection<ThreadsTables> = {
  name: 'wake-rules',
  version: '1',
  kinds: [...Object.values(RULE_KINDS), THREAD_KINDS.runEnded],
  reset: async (db) => {
    await db.deleteFrom('threads_rules').execute();
  },
  apply: async (db, event) => {
    // A rule ends with its thread.
    if (event.kind === THREAD_KINDS.runEnded) {
      if (THREAD_SCHEMAS.runEnded.parse(event.clear).state === 'ended') {
        await db.deleteFrom('threads_rules').where('thread_id', '=', event.subject.id).execute();
      }

      return;
    }

    const ruleID = event.subject.id;

    if (event.kind === RULE_KINDS.cancelled) {
      await db.deleteFrom('threads_rules').where('rule_id', '=', ruleID).execute();

      return;
    }

    if (event.kind === RULE_KINDS.woke) {
      await db
        .updateTable('threads_rules')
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
      .insertInto('threads_rules')
      .values({ rule_id: ruleID, ...row, last_wake_at_ms: null })
      .onConflict((conflict) => conflict.column('rule_id').doUpdateSet(row))
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('threads_rules').where('event_id', '=', event.eventID).execute();
  },
};
