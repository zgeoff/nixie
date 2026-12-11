import { createHash } from 'node:crypto';
import type { ImageRecord } from './read-transcript-images';

// The bytes of each image in base64, by the SHA-256 of those bytes, so an image block finds them by
// its digest. Bytes that hash to another digest than their block names find no block.
export function collectImageBytes(images: readonly ImageRecord[]): ReadonlyMap<string, string> {
  return new Map(
    images.flatMap((entry) =>
      entry.kind === 'lost'
        ? []
        : entry.images.map(
            (image) =>
              [
                createHash('sha256').update(image.bytes).digest('hex'),
                image.bytes.toBase64(),
              ] as const,
          ),
    ),
  );
}
