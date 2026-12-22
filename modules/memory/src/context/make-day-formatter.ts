import invariant from 'tiny-invariant';

// Formats a memory's day as v1 did, in the user's zone, with the year only when it is not the current one
// there: "8 May". It builds one Intl format for all the days, because building one is slow.
export function makeDayFormatter(zone: string, nowMs: number): (atMs: number) => string {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const current = splitDay(format, nowMs);

  return (atMs) => {
    const day = splitDay(format, atMs);
    const year = day.year === current.year ? '' : ` ${day.year}`;

    return `${day.day} ${day.month}${year}`;
  };
}

type DayPart = 'day' | 'month' | 'year';

function splitDay(format: Intl.DateTimeFormat, atMs: number): Readonly<Record<DayPart, string>> {
  const parts = format.formatToParts(atMs);

  const getPart = (type: DayPart): string => {
    const value = parts.find((part) => part.type === type)?.value;

    invariant(value !== undefined, `the date has no ${type}`);

    return value;
  };

  return { day: getPart('day'), month: getPart('month'), year: getPart('year') };
}
