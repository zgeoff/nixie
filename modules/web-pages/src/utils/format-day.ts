// A date such as 2026-11-04 as a sentence names it, such as 4 November, with its year when that isn't
// the year of today.
export function formatDay(date: string, today: string): string {
  const isThisYear = date.slice(0, 'YYYY'.length) === today.slice(0, 'YYYY'.length);

  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(isThisYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(Date.parse(`${date}T00:00:00Z`));
}
