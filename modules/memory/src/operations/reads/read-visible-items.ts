import type { ReadTx } from '@heynixie/kernel';
import type { MemoryScope, MemorySubject } from '../../types.ts';

export interface VisibleQuery {
  readonly nowMs: number;
  readonly subjects?: readonly MemorySubject[];
}

// The items search may return: active, not forgotten, before their end time, of the subjects
// asked for. Each comes with the last version that changed its text or end time. Search's own filter
// is synchronous, so the set is read first.
export async function readVisibleItems(
  tx: ReadTx<MemoryScope>,
  query: VisibleQuery,
): Promise<ReadonlyMap<string, number>> {
  let select = tx.db
    .selectFrom('memory_item_items as item')
    .innerJoin('memory_facts as facts', (join) =>
      join.onRef('facts.item_id', '=', 'item.item_id').onRef('facts.version', '=', 'item.version'),
    )
    .select(['item.item_id', 'facts.words_version'])
    .where('item.is_retired', '=', 0)
    .where('item.is_forgotten', '=', 0)
    .where((where) =>
      where.or([where('facts.until_ms', 'is', null), where('facts.until_ms', '>', query.nowMs)]),
    );

  if (query.subjects !== undefined) {
    select = select.where('facts.subject', 'in', [...query.subjects]);
  }

  const rows = await select.execute();

  return new Map(rows.map((row) => [row.item_id, row.words_version]));
}
