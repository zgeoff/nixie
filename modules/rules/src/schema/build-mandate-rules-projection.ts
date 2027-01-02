import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { MANDATE_RULE_WRITTEN_KIND } from '../mandate/constants.ts';
import { parseMandateRuleClear } from './parse-mandate-rule-clear.ts';
import type { RulesTables } from './rules-tables.ts';

// Reads only the envelope, so a forget leaves the mandate's state and end in place.
export function buildMandateRulesProjection(): Projection<RulesTables> {
  return {
    name: 'rule-mandate-rules',
    version: 3,
    kinds: [MANDATE_RULE_WRITTEN_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_mandate_rules').execute();
    },
    apply: insertRow,
    forget: insertRow,
  };
}

type ProjectionDB = Parameters<Projection<RulesTables>['forget']>[0];

async function insertRow(db: ProjectionDB, event: EventEnvelope): Promise<void> {
  const clear = parseMandateRuleClear(event.clear);

  await db
    .insertInto('rules_mandate_rules')
    .values({
      item_id: event.subject.id,
      action_id: clear.actionID,
      version: clear.version,
      expires_at_ms: clear.expiresAtMs,
    })
    .onConflict((conflict) =>
      conflict
        .column('item_id')
        .doUpdateSet({ version: clear.version })
        .where('rules_mandate_rules.action_id', '=', clear.actionID),
    )
    .execute();
}
