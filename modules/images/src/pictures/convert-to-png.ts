import { IMAGE_LIMITS } from '../constants.ts';
import type { PixelSize } from '../types.ts';

export type ConvertedPNG =
  | { readonly kind: 'png'; readonly bytes: Uint8Array<ArrayBuffer>; readonly size: PixelSize }
  | { readonly kind: 'unreadable'; readonly reason: string };

export interface PNGFit {
  // The long side to shrink the picture to, and further while it is too large. null keeps its size.
  readonly longEdge: number | null;
}

const SHRINK_FACTOR = 0.75;
const SHRINK_TRIES = 8;

// Decodes the bytes and encodes them again, so a stored picture is always a PNG that decodes, holds no
// metadata such as a photo's location, and that a provider takes whole.
export async function convertToPNG(bytes: Uint8Array, fit: PNGFit): Promise<ConvertedPNG> {
  try {
    const given = await new Bun.Image(bytes, { maxPixels: IMAGE_LIMITS.pixels }).metadata();

    let edge = Math.min(fit.longEdge ?? Infinity, Math.max(given.width, given.height));

    for (let attempt = 0; attempt < SHRINK_TRIES; attempt += 1) {
      const png = await new Bun.Image(bytes, { maxPixels: IMAGE_LIMITS.pixels })
        .resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
        .png()
        .bytes();

      if (png.byteLength <= IMAGE_LIMITS.storedBytes) {
        const size = await new Bun.Image(png).metadata();

        return {
          kind: 'png',
          bytes: new Uint8Array(png),
          size: { width: size.width, height: size.height },
        };
      }

      if (fit.longEdge === null) {
        return { kind: 'unreadable', reason: 'as a PNG it is past the 8 MiB that nixie keeps' };
      }

      edge = Math.floor(edge * SHRINK_FACTOR);
    }

    return { kind: 'unreadable', reason: 'it stays past 8 MiB at any size' };
  } catch {
    return { kind: 'unreadable', reason: 'it does not decode as a picture' };
  }
}
