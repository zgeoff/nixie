import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { readSourceRefs } from '../state/read-source-refs.ts';
import type { ImagesScope } from '../types.ts';

// What a copy of the file follows beside the file itself: the picture that holds it, and what that
// picture was imported from. Empty for a file that no picture holds.
export async function readLineage(
  tx: ReadTx<ImagesScope>,
  fileID: string,
): Promise<readonly SubjectRef[]> {
  const row = await tx.db
    .selectFrom('images_images')
    .select('image_id')
    .where('file_id', '=', fileID)
    .executeTakeFirst();

  if (row === undefined) {
    return [];
  }

  const sources = await readSourceRefs(tx, row.image_id);

  return [{ type: IMAGE_SUBJECT_TYPE, id: row.image_id }, ...sources];
}
