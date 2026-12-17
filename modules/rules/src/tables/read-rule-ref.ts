import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';

// The rule a short ID names, or null when no rule has it or the rule is forgotten.
export async function readRuleRef(
  tx: ReadTx<RulesScope>,
  shortID: string,
): Promise<SubjectRef | null> {
  const row = await tx.db
    .selectFrom('rules_rule_items')
    .select('item_id')
    .where('short_id', '=', shortID)
    .where('is_forgotten', '=', 0)
    .executeTakeFirst();

  return row === undefined ? null : { type: 'rules.rule', id: row.item_id };
}
