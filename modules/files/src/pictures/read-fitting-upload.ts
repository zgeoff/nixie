import { MAX_PIXELS } from './constants.ts';
import type { FittedPicture, PictureFit } from './types.ts';

// An uploaded picture as it is stored, when it already fits, or null. nixie encoded it as it came, so it
// needs no second encoding.
export async function readFittingUpload(
  bytes: Uint8Array,
  mediaType: string,
  fit: PictureFit,
): Promise<FittedPicture | null> {
  if (mediaType !== 'image/png' && mediaType !== 'image/jpeg') {
    return null;
  }

  if (fit.region !== undefined || bytes.byteLength > fit.maxBytes) {
    return null;
  }

  const size = await new Bun.Image(bytes, { maxPixels: MAX_PIXELS }).metadata();

  return Math.max(size.width, size.height) > fit.longEdge
    ? null
    : { kind: 'picture', mediaType, bytes, width: size.width, height: size.height };
}
