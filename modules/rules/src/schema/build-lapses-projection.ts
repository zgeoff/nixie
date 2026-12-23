import type { Projection } from '@heynixie/kernel';
import { RULE_LAPSED_KIND } from '../constants.ts';
import { parseLapseClear } from './parse-lapse-clear.ts';
import type { RulesTables } from './rules-tables.ts';

// Reads only the envelope, so a rebuild over erased events gives the same rows.
export function buildLapsesProjection(): Projection<RulesTables> {
  return {
    name: 'rule-lapses',
    version: 2,
    kinds: [RULE_LAPSED_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_lapses').execute();
    },
    apply: async (db, event) => {
      const clear = parseLapseClear(event.clear);

      await db
        .insertInto('rules_lapses')
        .values({ item_id: event.subject.id, version: clear.version, at_ms: event.atMs })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    },
    forget: async (db, event) => {
      const clear = parseLapseClear(event.clear);

      await db
        .insertInto('rules_lapses')
        .values({ item_id: event.subject.id, version: clear.version, at_ms: event.atMs })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    },
  };
}
