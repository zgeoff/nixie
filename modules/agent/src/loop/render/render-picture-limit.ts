import type { PictureLimit } from '../../types.ts';

const MEBIBYTE = 1024 * 1024;

// A picture limit in the user's words: whole mebibytes as MiB, and any other size in bytes, so a limit
// under 1 MiB never reads as 0.
export function renderPictureLimit(limit: PictureLimit): string {
  const size =
    limit.bytes % MEBIBYTE === 0
      ? `${String(limit.bytes / MEBIBYTE)} MiB`
      : `${limit.bytes.toLocaleString('en')} bytes`;

  const pictures = limit.count === 1 ? '1 picture' : `${String(limit.count)} pictures`;

  return `${pictures} and ${size} of them`;
}
