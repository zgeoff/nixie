import invariant from 'tiny-invariant';
import { getDateFormat } from './get-date-format.ts';

export type DatePart = 'weekday' | 'day' | 'month' | 'year' | 'hour' | 'minute';

export function splitDateParts(atMs: number, zone: string): Readonly<Record<DatePart, string>> {
  const parts = getDateFormat(zone).formatToParts(atMs);

  const getPart = (type: DatePart): string => {
    const value = parts.find((part) => part.type === type)?.value;

    invariant(value !== undefined, `the date has no ${type}`);

    return value;
  };

  return {
    weekday: getPart('weekday'),
    day: getPart('day'),
    month: getPart('month'),
    year: getPart('year'),
    hour: getPart('hour'),
    minute: getPart('minute'),
  };
}
