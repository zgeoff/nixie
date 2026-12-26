import { toWallClock } from './to-wall-clock.ts';

const MINUTE_MS = 60_000;

// How far the zone's wall clock runs ahead of UTC at the instant, to the minute.
export function toZoneOffsetMs(atMs: number, zone: string): number {
  const whole = Math.floor(atMs / MINUTE_MS) * MINUTE_MS;
  const local = toWallClock(whole, zone);

  return Date.UTC(local.year, local.month - 1, local.day) + local.minutes * MINUTE_MS - whole;
}
