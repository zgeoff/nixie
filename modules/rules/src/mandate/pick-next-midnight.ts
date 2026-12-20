import { toWallClock } from './to-wall-clock.ts';
import { toZoneOffsetMs } from './to-zone-offset-ms.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

// The first midnight after the instant, on the wall clock of the zone.
export function pickNextMidnight(atMs: number, zone: string): number {
  const local = toWallClock(atMs, zone);

  return toZonedInstant(Date.UTC(local.year, local.month - 1, local.day) + DAY_MS, zone, atMs);
}

// The first instant from notBeforeMs on whose wall clock in the zone reads wallMs, written as if it
// were UTC. A time the clock skips takes the instant the skip lands it on.
function toZonedInstant(wallMs: number, zone: string, notBeforeMs: number): number {
  const offsetBefore = toZoneOffsetMs(wallMs - DAY_MS, zone);
  const offsetAfter = toZoneOffsetMs(wallMs + DAY_MS, zone);

  const matches = [wallMs - offsetBefore, wallMs - offsetAfter].filter(
    (instant) => instant >= notBeforeMs && toZoneOffsetMs(instant, zone) === wallMs - instant,
  );

  return matches.length === 0 ? wallMs - offsetBefore : Math.min(...matches);
}
