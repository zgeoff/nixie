// An instant as a card shows it to you, on the clock of the zone: "Tue 4 Mar 2031 at 00:00
// (Australia/Sydney)".
export function formatCardTime(atMs: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(atMs));

  const pickPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  const date = `${pickPart('weekday')} ${pickPart('day')} ${pickPart('month')} ${pickPart('year')}`;

  return `${date} at ${pickPart('hour')}:${pickPart('minute')} (${zone})`;
}
