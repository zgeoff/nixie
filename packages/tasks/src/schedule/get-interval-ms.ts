import type { Repeat } from './types.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const FREQUENCY_MS = {
  minutely: MINUTE_MS,
  hourly: HOUR_MS,
  daily: DAY_MS,
  weekly: 7 * DAY_MS,
  monthly: 30 * DAY_MS,
  yearly: 365 * DAY_MS,
} as const;

// The nominal gap between 2 slots of a repeat, which the half-interval rule of a catch-up measures.
// The real gap varies with the days and hours the schedule names.
export function getIntervalMs(repeat: Repeat): number {
  return FREQUENCY_MS[repeat.frequency] * (repeat.interval ?? 1);
}
