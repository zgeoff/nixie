import type { OfferStanding, ReadAct } from '../../system/modules/types.ts';
import { pickField } from '../../system/utils/pick-field.ts';

// How a card's offer to mark its place known stands, by the list as it is now. A place can be known by
// one entry and blocked by a wider one, and then the block wins.
export async function readMarkStanding(input: unknown, read: ReadAct): Promise<OfferStanding> {
  const place = pickField(input, 'place');

  if (typeof place !== 'string') {
    return { isOffered: true, warning: null };
  }

  const [covering, blocked] = await Promise.all([
    read('places.list', { covers: place }),
    read('places.list', { covers: place, level: 'blocked' }),
  ]);

  return {
    isOffered: covering.total === 0,
    warning:
      blocked.total === 0
        ? null
        : `${place} is blocked now. If you approve this, nixie still goes ahead this once.`,
  };
}
