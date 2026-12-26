import { MAX_PIXELS } from './constants.ts';

const THUMBNAIL_LONG_EDGE = 512;

// A WebP of at most 512 pixels on its longer side, or null when the bytes don't decode as a picture.
export async function encodeThumbnail(
  picture: Uint8Array,
): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const encoded = await new Bun.Image(picture, { maxPixels: MAX_PIXELS })
      .resize(THUMBNAIL_LONG_EDGE, THUMBNAIL_LONG_EDGE, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp()
      .bytes();

    return new Uint8Array(encoded);
  } catch {
    return null;
  }
}
