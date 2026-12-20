import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { MANDATE_RULE_WRITTEN_KIND } from '../mandate/constants.ts';
import type { RulesTables } from './rules-tables.ts';

// Reads only the envelope, so a forget leaves the mandate's state and end in place.
export function buildMandateRulesProjection(): Projection<RulesTables> {
  return {
    name: 'rule-mandate-rules',
    version: '1',
    kinds: [MANDATE_RULE_WRITTEN_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_mandate_rules').execute();
    },
    apply: insertRow,
    forget: insertRow,
  };
}

const writtenClear = z.object({
  actionID: z.string(),
  version: z.int().positive(),
  expiresAtMs: z.int(),
});

type ProjectionDB = Parameters<Projection<RulesTables>['forget']>[0];

async function insertRow(db: ProjectionDB, event: EventEnvelope): Promise<void> {
  const clear = writtenClear.parse(event.clear);

  await db
    .insertInto('rules_mandate_rules')
    .values({
      item_id: event.subject.id,
      action_id: clear.actionID,
      version: clear.version,
      expires_at_ms: clear.expiresAtMs,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}
