import { formatZonedISO } from './format-zoned-iso.ts';
import { pickNextMidnight } from './pick-next-midnight.ts';
import type { MandateRefusal } from './types.ts';

const ZONE_UNKNOWN: MandateRefusal = {
  code: 'zone_unknown',
  message:
    "nixie doesn't know the time zone now, so it can't tell when midnight is. Propose the mandate again with until.",
};

export interface MandateClock {
  // the time the proposal gives, or undefined for the next midnight
  readonly untilMs: number | undefined;
  readonly nowMs: number;

  // null when it can't be read, so the next midnight is unknown
  readonly zone: string | null;
}

export type MandateEnd =
  | { readonly kind: 'ends'; readonly expiresAtMs: number }
  | { readonly kind: 'refused'; readonly refusal: MandateRefusal };

// When a mandate ends: at the time it gives, however far off, or the next midnight in the zone, and
// never in the past.
export function pickMandateEnd(clock: MandateClock): MandateEnd {
  if (clock.untilMs === undefined && clock.zone === null) {
    return { kind: 'refused', refusal: ZONE_UNKNOWN };
  }

  const zone = clock.zone ?? 'UTC';
  const expiresAtMs = clock.untilMs ?? pickNextMidnight(clock.nowMs, zone);

  if (expiresAtMs <= clock.nowMs) {
    return { kind: 'refused', refusal: buildPastRefusal(clock.nowMs, zone) };
  }

  return { kind: 'ends', expiresAtMs };
}

function buildPastRefusal(nowMs: number, zone: string): MandateRefusal {
  const now = formatZonedISO(nowMs, zone);

  return {
    code: 'expires_past',
    nowMs,
    message: `That end has passed: it is ${now} now. Propose the mandate again with a later until, or leave until out for the next midnight.`,
  };
}
