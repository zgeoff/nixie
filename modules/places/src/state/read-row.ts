import type { ReadTx } from '@heynixie/kernel';
import type { PlaceRow, PlacesScope } from '../types.ts';

// The entry with the ID, or whose text is this one, or undefined.
export function readRow(
  tx: Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint'>,
  wanted: { readonly placeID: string } | { readonly text: string },
): Promise<PlaceRow | undefined> {
  const query = tx.db.selectFrom('places_places').selectAll();

  return 'placeID' in wanted
    ? query.where('place_id', '=', wanted.placeID).executeTakeFirst()
    : query.where('key', '=', tx.fingerprint(wanted.text)).executeTakeFirst();
}
