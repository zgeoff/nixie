import { formatDate } from './format-date.ts';
import type { Day } from './types.ts';

const DAY_MS = 86_400_000;

const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' });

// a day of the last week as someone would say it, and an older one by its date
export function formatDay(day: Day, today: Day): string {
  const daysAgo = Math.round((Date.parse(today) - Date.parse(day)) / DAY_MS);

  if (daysAgo === 0) {
    return 'today';
  }

  if (daysAgo === 1) {
    return 'yesterday';
  }

  return daysAgo < 7 ? weekday.format(new Date(day)) : formatDate(day);
}
