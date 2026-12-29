import { isPicture } from '../life/is-picture.ts';
import { MAX_PIXELS } from './constants.ts';

// Checks a picture's type and decodes it. A large picture passes on its header when pixels are
// optional.
export async function probeIsPicture(
  mediaType: string,
  bytes: Uint8Array,
  pixels: 'optional' | 'required' = 'optional',
): Promise<boolean> {
  if (!isPicture(mediaType, bytes)) {
    return false;
  }

  try {
    const image = new Bun.Image(bytes, { maxPixels: Number.MAX_SAFE_INTEGER });

    const size = await image.metadata();

    if (size.width * size.height > MAX_PIXELS) {
      return pixels === 'optional';
    }

    await image.resize(1, 1).png().bytes();

    return true;
  } catch {
    return false;
  }
}
