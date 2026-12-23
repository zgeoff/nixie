import type { Day } from './types.ts';

const format = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export function formatDate(day: Day): string {
  return format.format(new Date(day));
}
