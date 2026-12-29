import type { OfferStanding, ReadAct } from '../../system/modules/types.ts';
import { pickField } from '../../system/utils/pick-field.ts';

// How a card's offer to mark its places known stands, by the list as it is now. A place can be known by
// one entry and blocked by a wider one, and then the block wins.
export async function readMarkStanding(input: unknown, read: ReadAct): Promise<OfferStanding> {
  const listed = pickField(input, 'places');

  const places = Array.isArray(listed)
    ? listed
        .map((entry) => pickField(entry, 'place'))
        .filter((place): place is string => typeof place === 'string')
    : [];

  if (places.length === 0) {
    return { isOffered: true, warning: null };
  }

  const standings = await Promise.all(
    places.map(async (place) => {
      const [covering, blocked] = await Promise.all([
        read('places.list', { covers: place }),
        read('places.list', { covers: place, level: 'blocked' }),
      ]);

      return { place, isCovered: covering.total > 0, isBlocked: blocked.total > 0 };
    }),
  );

  const blocked = standings.filter((one) => one.isBlocked).map((one) => one.place);

  return {
    // marking refuses the whole list for one blocked place, and changes nothing for one that is known
    isOffered: blocked.length === 0 && standings.some((one) => !one.isCovered),
    warning:
      blocked.length === 0
        ? null
        : `${blocked.join(', ')} ${blocked.length === 1 ? 'is' : 'are'} blocked now. If you approve this, nixie still goes ahead this once.`,
  };
}
