import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { IMAGE_SUBJECT_TYPE } from '../constants.ts';
import type { ImagesScope } from '../types.ts';

// The picture that holds the file, or null for a file of anything else.
export async function readHeldImage(
  tx: ReadTx<ImagesScope>,
  fileID: string,
): Promise<SubjectRef | null> {
  const row = await tx.db
    .selectFrom('images_images')
    .select('image_id')
    .where('file_id', '=', fileID)
    .executeTakeFirst();

  return row === undefined ? null : { type: IMAGE_SUBJECT_TYPE, id: row.image_id };
}
