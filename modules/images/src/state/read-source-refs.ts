import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { ImagesScope } from '../types.ts';

// What every event of an imported picture copies, so forgetting a file it came from takes each at once.
export async function readSourceRefs(
  tx: Pick<ReadTx<ImagesScope>, 'db'>,
  imageID: string,
): Promise<{ readonly role: 'copies'; readonly target: SubjectRef }[]> {
  const rows = await tx.db
    .selectFrom('images_sources')
    .select('file_id')
    .where('image_id', '=', imageID)
    .execute();

  return rows.map((row) => ({
    role: 'copies',
    target: { type: FILE_SUBJECT_TYPE, id: row.file_id },
  }));
}
