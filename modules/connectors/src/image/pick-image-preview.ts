import type { ToolImage } from '@heynixie/tools/definition';
import type { FittedImage } from '../fetch/fit-fetched-image';

// A draw can return its stored ID even when the preview alone exceeds the request limit.
export function pickImagePreview(fitted: FittedImage, limit: number | undefined): ToolImage | null {
  if (fitted.kind !== 'image') {
    return null;
  }

  const encodedBytes = Math.ceil(fitted.image.bytes.length / 3) * 4;

  return limit !== undefined && encodedBytes > limit ? null : fitted.image;
}
