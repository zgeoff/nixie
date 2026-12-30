import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { LINKS_SHOWN, MOMENT_TYPE } from '../constants.ts';
import { toMomentID } from '../to-moment-id.ts';
import type { LinkingMoments, MomentParts, MomentScope } from '../types.ts';
import { readAsker } from './read-asker.ts';
import { readHeldMoments } from './read-held-moments.ts';

// The active moments linked to each item, by the item's ID, the oldest first, for a caller that may
// read moments. An item with none has no entry.
export async function readLinksTo(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'items' | 'options'>,
  action: ActionOrigin,
  items: readonly SubjectRef[],
): Promise<ReadonlyMap<string, LinkingMoments>> {
  if (items.length === 0 || !action.mayUse('moments.read')) {
    return new Map();
  }

  const itemIDs = new Set(items.map((item) => item.id));

  const asker = await readAsker(tx, parts.options, action.actor);
  const held = await readHeldMoments(tx, parts, asker);

  const all = await tx.db
    .selectFrom('moments_links as link')
    .innerJoin('moments_stretches as stretch', 'stretch.moment_id', 'link.moment_id')
    .innerJoin('moments_moment_items as item', 'item.item_id', 'link.moment_id')
    .select(['link.moment_id', 'link.item_type', 'link.item_id'])
    .where('link.item_id', 'in', [...itemIDs])
    .where('item.is_retired', '=', 0)
    .orderBy('stretch.kept_seq')
    .execute();

  const links = all.filter((link) => held.has(link.moment_id));

  const linking = items
    .map((item) => {
      const momentIDs = links
        .filter((link) => link.item_type === item.type && link.item_id === item.id)
        .map((link) => link.moment_id);

      return { item, shown: momentIDs.slice(0, LINKS_SHOWN), total: momentIDs.length };
    })
    .filter((entry) => entry.total > 0);

  const shownIDs = [...new Set(linking.flatMap((entry) => entry.shown))];

  // Opens only the titles it shows, so activity lists no other moment as read.
  const reads = await parts.items.readMany(
    tx,
    shownIDs.map((id) => ({ type: MOMENT_TYPE, id })),
  );

  const titles = new Map(
    shownIDs.map((id, index) => {
      const read = reads[index];

      return [id, read?.kind === 'found' ? read.item.body.title : null];
    }),
  );

  return new Map(
    linking.map((entry) => [
      entry.item.id,
      {
        moments: entry.shown.map((id) => ({
          momentID: toMomentID(id),
          title: titles.get(id) ?? null,
        })),
        total: entry.total,
      },
    ]),
  );
}
