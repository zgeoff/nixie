import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { MOMENT_TYPE } from '../constants.ts';
import { toMomentID } from '../to-moment-id.ts';
import type { LinkingMoment, MomentParts, MomentScope } from '../types.ts';

// The active moments linked to each item, by the item's ID, the oldest first. An item with none has
// no entry.
export async function readLinksTo(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'items'>,
  items: readonly SubjectRef[],
): Promise<ReadonlyMap<string, readonly LinkingMoment[]>> {
  const itemIDs = new Set(items.map((item) => item.id));

  if (itemIDs.size === 0) {
    return new Map();
  }

  const links = await tx.db
    .selectFrom('moments_links as link')
    .innerJoin('moments_stretches as stretch', 'stretch.moment_id', 'link.moment_id')
    .innerJoin('moments_moment_items as item', 'item.item_id', 'link.moment_id')
    .select(['link.moment_id', 'link.item_type', 'link.item_id'])
    .where('link.item_id', 'in', [...itemIDs])
    .where('item.is_retired', '=', 0)
    .orderBy('stretch.kept_seq')
    .execute();

  const momentIDs = [...new Set(links.map((link) => link.moment_id))];

  const reads = await parts.items.readMany(
    tx,
    momentIDs.map((id) => ({ type: MOMENT_TYPE, id })),
  );

  const titles = new Map(
    momentIDs.map((id, index) => {
      const read = reads[index];

      return [id, read?.kind === 'found' ? read.item.body.title : null];
    }),
  );

  const found = new Map<string, readonly LinkingMoment[]>();

  for (const item of items) {
    const linking = links
      .filter((link) => link.item_type === item.type && link.item_id === item.id)
      .map((link) => ({
        momentID: toMomentID(link.moment_id),
        title: titles.get(link.moment_id) ?? null,
      }));

    if (linking.length > 0) {
      found.set(item.id, linking);
    }
  }

  return found;
}
