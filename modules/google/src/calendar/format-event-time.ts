const DAY_MS = 24 * 60 * 60_000;

// A time as a card shows it, on the clock of the offset it came with, such as Sun 14 Mar 2027, 09:30
// (+13:00). The end of a whole-day event shows the last day, which is the day before the date it holds.
export function formatEventTime(text: string, place: 'end' | 'start'): string {
  const [date = '', clock] = text.split('T');
  const midnightMs = Date.parse(`${date}T00:00:00Z`);

  if (Number.isNaN(midnightMs)) {
    return 'no time';
  }

  if (clock === undefined) {
    const dayMs = place === 'end' ? midnightMs - DAY_MS : midnightMs;

    return `${formatDay(dayMs)}, all day`;
  }

  const offset = /(?:Z|[+-]\d{2}:\d{2})$/u.exec(clock)?.[0] ?? 'Z';

  return `${formatDay(midnightMs)}, ${clock.slice(0, 5)} (${offset === 'Z' ? 'UTC' : offset})`;
}

function formatDay(atMs: number): string {
  return new Date(atMs)
    .toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    })
    .replaceAll(',', '');
}
