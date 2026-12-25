import type { ReadTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';

// Who last wrote, edited or restored each rule, by the rule's ID. A version alone names only its writer,
// and a restore writes no version. SQLite takes the actor from the row that holds the highest place.
export async function readWriters(
  tx: ReadTx<RulesScope>,
  ruleIDs: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const rows = await tx.db
    .selectFrom('rules_rule_changes')
    .select((eb) => ['item_id', 'actor_id', eb.fn.max<number>('seq').as('seq')])
    .where('item_id', 'in', ruleIDs)
    .where('kind', 'in', ['write', 'edit', 'restore'])
    .groupBy('item_id')
    .execute();

  return new Map(rows.map((row) => [row.item_id, row.actor_id]));
}
