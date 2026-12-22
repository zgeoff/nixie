import { imageLimits } from '@heynixie/contract';
import type { ToolImage } from '@heynixie/tools/definition';
import { encodeFittedImage } from './encode-fitted-image';

export type FittedImage =
  | {
      readonly kind: 'image';
      readonly image: ToolImage;
      readonly width: number;
      readonly height: number;
    }
  | { readonly kind: 'unreadable'; readonly reason: string };

// Bun.Image refuses a canvas past this many pixels from its header, before it decodes, so a small
// file that claims a huge canvas cannot take the host's memory: 25 million pixels decode to 100 MB.
const maxPixels = 25_000_000;

// Every image is decoded and encoded again: a clean header can come before pixels that never
// decode, and the SDK resends each image in every later request of the session. Bun runs the
// decode and the encode on its own worker threads, off the event loop.
export async function fitFetchedImage(
  bytes: Uint8Array,
  longEdge: number,

  // a test passes a smaller limit, so it can reach it without a multi-megabyte image
  maxBytes: number = imageLimits.bytes,
): Promise<FittedImage> {
  try {
    const image = new Bun.Image(bytes, { maxPixels }).resize(longEdge, longEdge, {
      fit: 'inside',
      withoutEnlargement: true,
    });

    const metadata = await image.metadata();

    const format = metadata.format === 'jpeg' ? 'jpeg' : 'png';

    return await encodeFittedImage(image, format, maxBytes);
  } catch (error) {
    return { kind: 'unreadable', reason: toImageErrorReason(error) };
  }
}

function toImageErrorReason(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }

  return String(error);
}
