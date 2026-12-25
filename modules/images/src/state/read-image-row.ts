import type { ReadTx } from '@heynixie/kernel';
import type { ImageRow, ImagesScope } from '../types.ts';

export async function readImageRow(
  tx: Pick<ReadTx<ImagesScope>, 'db'>,
  imageID: string,
): Promise<ImageRow | null> {
  const row = await tx.db
    .selectFrom('images_images')
    .selectAll()
    .where('image_id', '=', imageID)
    .executeTakeFirst();

  return row ?? null;
}
