import type { ImageRef } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { ImageRecord } from './read-transcript-images';

// The bytes in base64 of each image the input sends, in the order of its image blocks, each taken
// from the record and place the input names for it.
export function collectImageBytes(
  images: readonly ImageRecord[],
  refs: readonly ImageRef[],
): readonly string[] {
  return refs.map((ref) => {
    const image = images
      .find((entry) => entry.record === ref.record)
      ?.images.find((entry) => entry.place === ref.place);

    invariant(image !== undefined, `the step read no image ${ref.place} of record ${ref.record}`);

    return image.bytes.toBase64();
  });
}
