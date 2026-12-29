import type { BigIntStats } from 'node:fs';

export function formatStageIdentity(folder: BigIntStats, path: string): string {
  return `${String(folder.dev)}:${String(folder.ino)}:${String(folder.birthtimeNs)}:${path}`;
}
