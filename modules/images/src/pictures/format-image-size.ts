import type { PixelSize } from '../types.ts';

export function formatImageSize(size: PixelSize): string {
  return `${String(size.width)}x${String(size.height)}`;
}
