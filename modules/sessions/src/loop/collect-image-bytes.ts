import { createHash } from 'node:crypto';
import type { ImageRecord } from './read-transcript-images';

// The bytes in base64 of each image from the record `from` on, which the input still sends, by the
// SHA-256 of those bytes, so an image block finds them by its digest.
export function collectImageBytes(
  images: readonly ImageRecord[],
  from: number,
): ReadonlyMap<string, string> {
  return new Map(
    images.flatMap((entry) =>
      entry.kind === 'lost' || entry.record < from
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
