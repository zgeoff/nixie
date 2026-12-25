import { MINUTE_MS } from '../constants.ts';

const DEFAULT_MS = 5 * MINUTE_MS;
const LONGEST_MS = 24 * 60 * MINUTE_MS;

// How long nixie leaves a site alone after a reply, or null for no pause.
export function pickPauseMs(
  status: number,
  retryAfter: string | null,
  nowMs: number,
): number | null {
  if (status !== 429 && status !== 503) {
    return null;
  }

  const asked = /^\d+$/u.test(retryAfter ?? '')
    ? Number(retryAfter) * 1000
    : Date.parse(retryAfter ?? '') - nowMs;

  return Number.isNaN(asked) ? DEFAULT_MS : Math.min(LONGEST_MS, Math.max(1000, asked));
}
