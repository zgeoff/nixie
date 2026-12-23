import type { Day } from './types.ts';

const DAY_MS = 86_400_000;

const formats = {
  date: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }),
  month: new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }),
  weekday: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' }),
};

export function formatDate(day: Day): string {
  return formats.date.format(new Date(day));
}

export function formatMonth(day: Day): string {
  return formats.month.format(new Date(day));
}

// a day of the last week, as someone would say it
export function formatDay(day: Day, today: Day): string {
  const daysAgo = Math.round((Date.parse(today) - Date.parse(day)) / DAY_MS);

  if (daysAgo === 0) {
    return 'today';
  }

  return daysAgo === 1 ? 'yesterday' : formats.weekday.format(new Date(day));
}
