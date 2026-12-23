import type { Day } from './types.ts';

const format = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' });

export function formatMonth(day: Day): string {
  return format.format(new Date(day));
}
