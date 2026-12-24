import { FILE_SUBJECT_TYPE } from '@heynixie/files';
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

// Puts a staged picture in the library, with every event and the file copying what it came from.
export async function writeKept(
  files: Pick<Files, 'save'>,
  tx: WriteTx<ImagesScope>,
  staged: Extract<StagedPicture, { kind: 'staged' }>,
  options: KeepOptions,
): Promise<WrittenPicture> {
  const image = tx.newSubject(IMAGE_SUBJECT_TYPE);

  await files.save(tx.wired, staged, {
    copies: [image, ...options.copies],
    isShared: true,
    isListed: false,
  });

  await tx.append({
    kind: IMAGE_KINDS.imported,
    subject: image,
    references: options.copies.map((target) => ({ role: 'copies', target })),
    clear: {
      file: staged.staged,
      sources: options.copies.filter((ref) => ref.type === FILE_SUBJECT_TYPE).map((ref) => ref.id),
      size: formatImageSize(staged.size),
      hasPhoto: options.hasPhoto,
    },
  });

  return { imageID: image.id, fileID: staged.staged };
}
