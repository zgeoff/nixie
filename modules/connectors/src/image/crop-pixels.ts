import type { ImageRegion } from '@heynixie/tools/definition';
import type { PngPixels } from './read-png-pixels';

export function cropPixels(pixels: PngPixels, region: ImageRegion): PngPixels {
  const columns = pickSpan(region.left, region.width, pixels.width);
  const rows = pickSpan(region.top, region.height, pixels.height);
  const width = columns.length;
  const height = rows.length;

  const rgba = new Uint8Array(width * height * 4);

  for (let row = 0; row < height; row += 1) {
    const from = ((rows.start + row) * pixels.width + columns.start) * 4;

    rgba.set(pixels.rgba.subarray(from, from + width * 4), row * width * 4);
  }

  return { width, height, rgba };
}

interface PixelSpan {
  readonly start: number;
  readonly length: number;
}

// 0.1 + 0.2 is a little over 0.3, which would round a crop out to one pixel too many
const roundingSlack = 1e-6;

// Rounds outward to whole pixels, stops at the picture's edge and keeps at least one pixel.
function pickSpan(from: number, share: number, side: number): PixelSpan {
  const start = Math.min(side - 1, Math.floor(from * side + roundingSlack));
  const end = Math.min(side, Math.ceil((from + share) * side - roundingSlack));

  return { start, length: Math.max(1, end - start) };
}
