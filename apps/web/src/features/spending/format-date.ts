// A date such as 2026-11-04 with the day first, as nixie's messages write it, and with its year when
// that isn't the year of today.
export function formatDate(date: string, today: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  });
}
