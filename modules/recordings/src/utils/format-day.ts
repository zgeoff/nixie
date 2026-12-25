// A date such as 2026-11-05 with the day first, and with its year when that isn't the year of today.
export function formatDay(date: string, today: string): string {
  const isThisYear = date.slice(0, 'YYYY'.length) === today.slice(0, 'YYYY'.length);

  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(isThisYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  });
}
