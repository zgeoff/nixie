import { TAP_LIMITS } from '@heynixie/screen-page';
import { MINUTE_MS } from '../constants.ts';

export interface TapLimits {
  // Whether the region may send one more now, which it then counts.
  readonly take: (key: string, nowMs: number) => boolean;
}

// How often each region sent something, in memory. The page around the frame keeps the same limits, so
// this is reached only by a page that doesn't.
export function createTapLimits(): TapLimits {
  const sent = new Map<string, readonly number[]>();

  return {
    take: (key, nowMs) => {
      const recent = (sent.get(key) ?? []).filter((atMs) => nowMs - atMs < MINUTE_MS);
      const last = recent.at(-1);

      const isAllowed =
        recent.length < TAP_LIMITS.perMinute &&
        (last === undefined || nowMs - last >= TAP_LIMITS.everyMs);

      const next = isAllowed ? [...recent, nowMs] : recent;

      sent.set(key, next);

      return isAllowed;
    },
  };
}
