import type { ReadTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { StoredRule } from '../types.ts';

// The short ID of the mandate that holds each rule, by the rule's ID. A mandate holds a rule while the
// rule is still as the mandate wrote it.
export async function readRuleMandates(
  tx: ReadTx<RulesScope>,
  rules: readonly StoredRule[],
): Promise<ReadonlyMap<string, string>> {
  const written = await tx.db
    .selectFrom('rules_mandate_rules')
    .innerJoin('rules_mandates', 'rules_mandates.action_id', 'rules_mandate_rules.action_id')
    .select([
      'rules_mandate_rules.item_id',
      'rules_mandate_rules.version',
      'rules_mandates.short_id',
    ])
    .execute();

  const versions = new Map(rules.map((rule) => [rule.item.id, rule.version]));

  return new Map(
    written
      .filter((row) => versions.get(row.item_id) === row.version)
      .map((row) => [row.item_id, row.short_id]),
  );
}
