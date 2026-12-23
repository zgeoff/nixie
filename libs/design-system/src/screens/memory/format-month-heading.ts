import { formatMonth } from './format-month.ts';
import type { Day } from './types.ts';

// the month, and the year when it is not this one
export function formatMonthHeading(day: Day, today: Day): string {
  const year = day.slice(0, 4);

  return year === today.slice(0, 4) ? formatMonth(day) : `${formatMonth(day)} ${year}`;
}
