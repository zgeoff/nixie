import type { WiredRead } from '@heynixie/kernel';
import type { WakeLimit } from './write-delivery.ts';

// How many wakes in a row threads may give each other now, as the transaction at hand sees it. It is
// Infinity when there is no limit.
export async function readWakeTimes(wired: WiredRead, limit: WakeLimit): Promise<number> {
  const times = typeof limit.times === 'number' ? limit.times : await limit.times(wired);

  return times === 0 ? Number.POSITIVE_INFINITY : times;
}
