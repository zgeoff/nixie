export interface PictureLimits {
  // the most pixels the longer side keeps
  readonly longEdge: number;
  readonly maxBytes: number;
}

export type FittedPicture =
  | {
      readonly kind: 'picture';
      readonly mediaType: 'image/png' | 'image/jpeg';
      readonly bytes: Uint8Array;
      readonly width: number;
      readonly height: number;
    }
  | { readonly kind: 'unreadable'; readonly reason: string }
  | { readonly kind: 'too-big'; readonly maxBytes: number };

// Bun.Image refuses a canvas past this many pixels from its header, before it decodes, so a small
// file that claims a huge canvas can't take the host's memory: 25 million pixels decode to 100 MB.
const MAX_PIXELS = 25_000_000;
const JPEG_QUALITY = 85;

// A JPEG stays a JPEG and any other picture becomes a PNG. A fresh encoding keeps no metadata, such
// as a photo's location, and proves the pixels decode past a clean header. Bun decodes and encodes
// on its own worker threads, off the event loop.
export async function fitPicture(bytes: Uint8Array, limits: PictureLimits): Promise<FittedPicture> {
  try {
    const image = new Bun.Image(bytes, { maxPixels: MAX_PIXELS }).resize(
      limits.longEdge,
      limits.longEdge,
      { fit: 'inside', withoutEnlargement: true },
    );

    const metadata = await image.metadata();

    const mediaType: 'image/png' | 'image/jpeg' =
      metadata.format === 'jpeg' ? 'image/jpeg' : 'image/png';

    const encoded =
      mediaType === 'image/png'
        ? await image.png().bytes()
        : await image.jpeg({ quality: JPEG_QUALITY }).bytes();

    // A PNG of a photo can stay past the limit at the long edge, where a JPEG fits, at the cost of
    // any transparency.
    const fitted =
      encoded.byteLength > limits.maxBytes && mediaType === 'image/png'
        ? {
            bytes: await image.jpeg({ quality: JPEG_QUALITY }).bytes(),
            mediaType: 'image/jpeg' as const,
          }
        : { bytes: encoded, mediaType };

    if (fitted.bytes.byteLength > limits.maxBytes) {
      return { kind: 'too-big', maxBytes: limits.maxBytes };
    }

    return {
      kind: 'picture',
      mediaType: fitted.mediaType,
      bytes: fitted.bytes,
      width: image.width,
      height: image.height,
    };
  } catch (error) {
    return { kind: 'unreadable', reason: toPictureErrorReason(error) };
  }
}

function toPictureErrorReason(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }

  return String(error);
}
