import type { WiredRead } from '@heynixie/kernel';
import type { WakeLimit } from './write-delivery.ts';

// How many wakes in a row threads may give each other now, as the transaction at hand sees it.
export function readWakeTimes(wired: WiredRead, limit: WakeLimit): Promise<number> {
  return typeof limit.times === 'number' ? Promise.resolve(limit.times) : limit.times(wired);
}
