// A time as text on the zone's clock, to the minute, with its offset: "2027-01-05T19:00+01:00".
export function formatLocalTime(atMs: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  }).formatToParts(atMs);

  const pickPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  const date = `${pickPart('year')}-${pickPart('month')}-${pickPart('day')}`;

  // "GMT+01:00", or "GMT" alone when the zone's clock shows UTC.
  const offset = pickPart('timeZoneName').slice('GMT'.length);

  return `${date}T${pickPart('hour')}:${pickPart('minute')}${offset === '' ? '+00:00' : offset}`;
}
