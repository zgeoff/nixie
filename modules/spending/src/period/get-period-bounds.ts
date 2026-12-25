import { match } from 'ts-pattern';
import type { Period } from '../types.ts';

export interface PeriodBounds {
  // The first date of the period, and the first one after it.
  readonly from: string;
  readonly next: string;
}

const DAY_MS = 24 * 60 * 60_000;
const DAYS_IN_WEEK = 7;

// The day, the week or the month that a date falls in. A week starts on Monday.
export function getPeriodBounds(date: string, period: Period): PeriodBounds {
  const atMs = Date.parse(`${date}T00:00:00Z`);

  const day = new Date(atMs);

  return match(period)
    .with('day', () => ({ from: date, next: toDate(atMs + DAY_MS) }))
    .with('week', () => {
      const sinceMonday = (day.getUTCDay() + DAYS_IN_WEEK - 1) % DAYS_IN_WEEK;
      const mondayMs = atMs - sinceMonday * DAY_MS;

      return { from: toDate(mondayMs), next: toDate(mondayMs + DAYS_IN_WEEK * DAY_MS) };
    })
    .with('month', () => ({
      from: toDate(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1)),
      next: toDate(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1)),
    }))
    .exhaustive();
}

function toDate(atMs: number): string {
  return new Date(atMs).toISOString().slice(0, 'YYYY-MM-DD'.length);
}
