import type { ImageTally } from '../types';

const mebibyte = 1024 * 1024;

// A profile's image limit as you would set it again: whole mebibytes as MiB, any other size in bytes,
// so a limit under 1 MiB never reads as 0.
export function renderImageLimit(limit: ImageTally): string {
  const size =
    limit.bytes % mebibyte === 0
      ? `${String(limit.bytes / mebibyte)} MiB`
      : `${limit.bytes.toLocaleString('en')} bytes`;

  const images = limit.count === 1 ? '1 image' : `${String(limit.count)} images`;

  return `${images} and ${size} of them`;
}
