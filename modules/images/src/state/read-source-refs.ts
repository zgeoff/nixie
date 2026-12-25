import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { ImagesScope } from '../types.ts';

// What every event of an imported picture copies, so forgetting what it came from takes each at once.
export async function readSourceRefs(
  tx: Pick<ReadTx<ImagesScope>, 'db'>,
  imageID: string,
): Promise<{ readonly role: 'copies'; readonly target: SubjectRef }[]> {
  const rows = await tx.db
    .selectFrom('images_sources')
    .select(['source_type', 'source_id'])
    .where('image_id', '=', imageID)
    .execute();

  return rows.map((row) => ({
    role: 'copies',
    target: { type: row.source_type, id: row.source_id },
  }));
}
