import type { BigIntStats } from 'node:fs';

export function formatUpgradeStageIdentity(folder: BigIntStats): string {
  return `${String(folder.dev)}:${String(folder.ino)}:${String(folder.birthtimeNs)}`;
}
