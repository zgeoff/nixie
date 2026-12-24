import { formatZonedISO } from './format-zoned-iso.ts';
import { pickNextMidnight } from './pick-next-midnight.ts';
import type { MandateRefusal } from './types.ts';

const HOUR_MS = 60 * 60 * 1000;

const ZONE_UNKNOWN: MandateRefusal = {
  code: 'zone_unknown',
  message:
    'The mandate was refused: zone_unknown. nixie does not know the time zone now, so it can not tell when the next midnight is. Propose again with expires.',
};

export interface MandateClock {
  // the ISO time the proposal gives, or undefined for the next midnight
  readonly expires: string | undefined;
  readonly nowMs: number;

  // null when it can't be read, so the next midnight is unknown
  readonly zone: string | null;
  readonly maxHours: number;
}

export type MandateEnd =
  | { readonly kind: 'ends'; readonly expiresAtMs: number }
  | { readonly kind: 'refused'; readonly refusal: MandateRefusal };

// When a mandate ends: at the time it gives, or the next midnight in the zone, and never in the
// past or past the longest mandate allowed.
export function pickMandateEnd(clock: MandateClock): MandateEnd {
  if (clock.expires === undefined && clock.zone === null) {
    return { kind: 'refused', refusal: ZONE_UNKNOWN };
  }

  const zone = clock.zone ?? 'UTC';

  const expiresAtMs =
    clock.expires === undefined ? pickNextMidnight(clock.nowMs, zone) : Date.parse(clock.expires);

  if (expiresAtMs <= clock.nowMs) {
    return { kind: 'refused', refusal: buildPastRefusal(clock.nowMs, zone) };
  }

  const latestAtMs = clock.nowMs + clock.maxHours * HOUR_MS;

  if (expiresAtMs > latestAtMs) {
    const latest = formatZonedISO(latestAtMs, zone);

    return {
      kind: 'refused',
      refusal: {
        code: 'expires_beyond_max',
        message: `The mandate was refused: expires_beyond_max. maxHours: ${clock.maxHours}. latestExpiry: ${latest}. Propose again with expires at or before latestExpiry.`,
      },
    };
  }

  return { kind: 'ends', expiresAtMs };
}

function buildPastRefusal(nowMs: number, zone: string): MandateRefusal {
  const now = formatZonedISO(nowMs, zone);

  return {
    code: 'expires_past',
    message: `The mandate was refused: expires_past. now: ${now}. Propose again with expires after now, or leave expires out for the next midnight.`,
  };
}
