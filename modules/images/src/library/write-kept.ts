import type { Files } from '@heynixie/files';
import type { WriteTx } from '@heynixie/kernel';
import { IMAGE_KINDS, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { formatImageSize } from '../pictures/format-image-size.ts';
import type { ImageID } from '../state/to-image-id.ts';
import type { ImagesScope, KeepOptions, StagedPicture } from '../types.ts';

interface WrittenPicture {
  readonly imageID: ImageID;
  readonly fileID: string;
}

// Puts a staged picture in the library, with a private file of its own.
export async function writeKept(
  files: Pick<Files, 'save'>,
  tx: WriteTx<ImagesScope>,
  staged: Extract<StagedPicture, { kind: 'staged' }>,
  options: KeepOptions,
): Promise<WrittenPicture> {
  const image = tx.newSubject(IMAGE_SUBJECT_TYPE);

  await files.save(tx.wired, staged, {
    copies: [image],
    isShared: true,
    isListed: false,
  });

  await tx.append({
    kind: IMAGE_KINDS.imported,
    subject: image,

    clear: {
      file: staged.staged,
      size: formatImageSize(staged.size),
      hasPhoto: options.hasPhoto,
    },
  });

  return { imageID: image.id, fileID: staged.staged };
}
