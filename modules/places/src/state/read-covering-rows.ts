import type { ReadTx } from '@heynixie/kernel';
import { collectCoveringTexts } from '../parse/collect-covering-texts.ts';
import type { PlaceLevel, PlaceRow, PlacesScope, ReachedPlace } from '../types.ts';

// Each entry at the level that covers the place, the narrowest first. It opens no sealed text, because
// the key of each text that could cover the place is enough to find it.
export async function readCoveringRows(
  tx: Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint'>,
  place: ReachedPlace,
  level: PlaceLevel,
): Promise<readonly PlaceRow[]> {
  const keys = collectCoveringTexts(place, level).map((text) => tx.fingerprint(text));

  const rows = await tx.db
    .selectFrom('places_places')
    .selectAll()
    .where('level', '=', level)
    .where('key', 'in', keys)
    .execute();

  return rows.toSorted((left, right) => keys.indexOf(left.key) - keys.indexOf(right.key));
}
