import { isPicture } from '../life/is-picture.ts';

// Whether the bytes are a picture of the type: they start as one, and its header reads. A picture of any
// size counts, because this decodes no pixel.
export async function probeIsPicture(mediaType: string, bytes: Uint8Array): Promise<boolean> {
  if (!isPicture(mediaType, bytes)) {
    return false;
  }

  try {
    const size = await new Bun.Image(bytes, { maxPixels: Number.MAX_SAFE_INTEGER }).metadata();

    return size.width > 0;
  } catch {
    return false;
  }
}
