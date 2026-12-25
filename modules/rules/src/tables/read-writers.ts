import type { ReadTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';

// Who last wrote, edited or restored each rule, by its ID, for a version alone names no restorer. An edit
// that only takes a card's change out again counts for nobody, because whoever stopped the task said
// nothing of their own. SQLite takes the actor from the row that holds the highest place.
export async function readWriters(
  tx: ReadTx<RulesScope>,
  ruleIDs: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const rows = await tx.db
    .selectFrom('rules_rule_changes as change')
    .leftJoin('rules_task_rules as taken', (join) =>
      join
        .onRef('taken.item_id', '=', 'change.item_id')
        .onRef('taken.version', '=', 'change.version')
        .on('taken.change', '=', 'taken-out'),
    )
    .select((eb) => [
      'change.item_id',
      'change.actor_id',
      eb.fn.max<number>('change.seq').as('seq'),
    ])
    .where('change.item_id', 'in', ruleIDs)
    .where('change.kind', 'in', ['write', 'edit', 'restore'])
    .where((eb) => eb.or([eb('change.kind', '!=', 'edit'), eb('taken.event_id', 'is', null)]))
    .groupBy('change.item_id')
    .execute();

  return new Map(rows.map((row) => [row.item_id, row.actor_id]));
}
