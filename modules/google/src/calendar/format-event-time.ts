const DAY_MS = 24 * 60 * 60_000;

// A time as a card shows it, on the clock of the zone given and with its city, such as Sun 14 Mar 2027,
// 09:30 Auckland. The end of a whole-day event shows the last day, which is the day before the date it
// holds.
export function formatEventTime(text: string, place: 'end' | 'start', zone: string): string {
  const atMs = Date.parse(text);

  if (Number.isNaN(atMs)) {
    return 'no time';
  }

  if (!text.includes('T')) {
    const dayMs = place === 'end' ? atMs - DAY_MS : atMs;

    return `${formatDay(dayMs, 'UTC')} (all day)`;
  }

  const clock = new Date(atMs).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: zone,
  });

  const city = (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ');

  return `${formatDay(atMs, zone)}, ${clock} ${city}`;
}

function formatDay(atMs: number, zone: string): string {
  return new Date(atMs)
    .toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: zone,
    })
    .replaceAll(',', '');
}
