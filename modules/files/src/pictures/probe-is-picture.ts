import { isPicture } from '../life/is-picture.ts';
import { MAX_PIXELS } from './constants.ts';

// Whether the bytes are a picture of the type: they start as one, and they decode. A picture past the
// pixels that nixie decodes is taken at its header.
export async function probeIsPicture(mediaType: string, bytes: Uint8Array): Promise<boolean> {
  if (!isPicture(mediaType, bytes)) {
    return false;
  }

  try {
    const image = new Bun.Image(bytes, { maxPixels: Number.MAX_SAFE_INTEGER });

    const size = await image.metadata();

    if (size.width * size.height <= MAX_PIXELS) {
      await image.resize(1, 1).png().bytes();
    }

    return true;
  } catch {
    return false;
  }
}
