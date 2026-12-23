import { MAX_PIXELS } from './constants.ts';
import { cutPicture } from './cut-picture.ts';
import type { FittedPicture, PictureFit } from './types.ts';

// A JPEG stays a JPEG and any other picture becomes a PNG, as does a part cut from any. A fresh encoding
// keeps no metadata, such as a photo's location, and proves the pixels decode past a clean header. Bun
// decodes and encodes on its own worker threads, off the event loop.
export async function fitPicture(bytes: Uint8Array, fit: PictureFit): Promise<FittedPicture> {
  try {
    const region = fit.region;
    const shown = region === undefined ? bytes : await cutPicture(bytes, region, fit.longEdge);

    const image = new Bun.Image(shown, { maxPixels: MAX_PIXELS }).resize(
      fit.longEdge,
      fit.longEdge,
      { fit: 'inside', withoutEnlargement: region === undefined },
    );

    return await encodeFitted(image, fit.maxBytes);
  } catch (error) {
    return { kind: 'unreadable', reason: toPictureErrorReason(error) };
  }
}

const JPEG_QUALITY = 85;

async function encodeFitted(image: Bun.Image, maxBytes: number): Promise<FittedPicture> {
  const metadata = await image.metadata();

  const mediaType: 'image/png' | 'image/jpeg' =
    metadata.format === 'jpeg' ? 'image/jpeg' : 'image/png';

  const encoded =
    mediaType === 'image/png'
      ? await image.png().bytes()
      : await image.jpeg({ quality: JPEG_QUALITY }).bytes();

  // A PNG of a photo can stay past the limit at the long edge, where a JPEG fits, at the cost of any
  // transparency.
  const fitted =
    encoded.byteLength > maxBytes && mediaType === 'image/png'
      ? {
          bytes: await image.jpeg({ quality: JPEG_QUALITY }).bytes(),
          mediaType: 'image/jpeg' as const,
        }
      : { bytes: encoded, mediaType };

  if (fitted.bytes.byteLength > maxBytes) {
    return { kind: 'too-big', maxBytes };
  }

  return {
    kind: 'picture',
    mediaType: fitted.mediaType,
    bytes: fitted.bytes,
    width: image.width,
    height: image.height,
  };
}

function toPictureErrorReason(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }

  return String(error);
}
