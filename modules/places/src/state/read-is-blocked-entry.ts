import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { PlacesScope } from '../types.ts';

// Whether a forget of the entry would lift a block, which lets nixie reach the place again.
export async function readIsBlockedEntry(
  tx: Pick<ReadTx<PlacesScope>, 'db'>,
  subject: SubjectRef,
): Promise<boolean> {
  const row = await tx.db
    .selectFrom('places_places')
    .select('level')
    .where('place_id', '=', subject.id)
    .executeTakeFirst();

  return row?.level === 'blocked';
}
