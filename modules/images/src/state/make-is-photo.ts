import type { Files } from '@heynixie/files';
import type { ActionOrigin, FeatureKit, ReadTx } from '@heynixie/kernel';
import type { ImagesOptions, ImagesScope, IsPhoto } from '../types.ts';

// Whether a picture counts as a photo of the user's: the mark that the library keeps with its own, and
// for any other image, whether a code run could have copied one into it. A file that is no image, and
// one that the asker can't open, count as none.
export function makeIsPhoto(
  kit: Pick<FeatureKit<ImagesScope>, 'readPort'>,
  files: Pick<Files, 'readInfo'>,
  options: Pick<ImagesOptions, 'isDrawnByCode'>,
): IsPhoto {
  const readIsPhoto = kit.readPort(
    async (
      tx: ReadTx<ImagesScope>,
      action: Pick<ActionOrigin, 'actor' | 'cause'>,
      fileID: string,
    ): Promise<boolean> => {
      const own = await tx.db
        .selectFrom('images_images')
        .select('has_photo')
        .where('file_id', '=', fileID)
        .executeTakeFirst();

      if (own !== undefined) {
        return own.has_photo === 1;
      }

      const info = await files.readInfo({ wired: tx.wired, action }, fileID);

      if (info === null || 'kind' in info || !info.mediaType.startsWith('image/')) {
        return false;
      }

      return (
        options.isDrawnByCode === undefined || !(await options.isDrawnByCode(tx.wired, fileID))
      );
    },
  );

  return (tx, fileID) => readIsPhoto(tx.wired, tx.action, fileID);
}
