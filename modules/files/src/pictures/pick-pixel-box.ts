import type { PictureRegion } from './types.ts';

export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

export interface PixelBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

// The whole pixels that a region covers: rounded outward, stopped at the picture's edge, and at least 1
// pixel each way.
export function pickPixelBox(region: PictureRegion, size: PictureSize): PixelBox {
  const columns = pickSpan(region.left, region.width, size.width);
  const rows = pickSpan(region.top, region.height, size.height);

  return { left: columns.start, top: rows.start, width: columns.length, height: rows.length };
}

interface PixelSpan {
  readonly start: number;
  readonly length: number;
}

// 0.1 + 0.2 is a little over 0.3, which would round a part out to one pixel too many
const ROUNDING_SLACK = 1e-9;

function pickSpan(from: number, share: number, side: number): PixelSpan {
  const start = Math.min(side - 1, Math.floor(from * side + ROUNDING_SLACK));
  const end = Math.min(side, Math.ceil((from + share) * side - ROUNDING_SLACK));

  return { start, length: Math.max(1, end - start) };
}
