import type { PinnedImage } from '../types.ts';
import { findPinnedDigest } from './find-pinned-digest.ts';

// A reference with no digest can come to name another image, so no wait puts it right.
export function requirePinnedDigest(image: PinnedImage): string {
  const digest = findPinnedDigest(image.ref);

  if (digest === undefined) {
    throw new Error(`the image ${image.name} is not pinned by digest: ${image.ref}`);
  }

  return digest;
}
