import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { RULE_LAPSED_KIND } from '../constants.ts';
import type { RulesTables } from './rules-tables.ts';

const lapseClear = z.object({ version: z.int().positive() });

// Reads only the envelope, so a rebuild over erased events gives the same rows.
export function buildLapsesProjection(): Projection<RulesTables> {
  return {
    name: 'rule-lapses',
    version: '1',
    kinds: [RULE_LAPSED_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_lapses').execute();
    },
    apply: async (db, event) => {
      const clear = lapseClear.parse(event.clear);

      await db
        .insertInto('rules_lapses')
        .values({ item_id: event.subject.id, version: clear.version, at_ms: event.atMs })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    },
    forget: async (db, event) => {
      const clear = lapseClear.parse(event.clear);

      await db
        .insertInto('rules_lapses')
        .values({ item_id: event.subject.id, version: clear.version, at_ms: event.atMs })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    },
  };
}
