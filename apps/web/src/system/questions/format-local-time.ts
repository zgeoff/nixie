// An instant as a date and time picker takes it, such as 2031-05-09T18:00, on the clock of the zone.
export function formatLocalTime(atMs: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    month: '2-digit',
    timeZone: zone,
    year: 'numeric',
  }).formatToParts(new Date(atMs));

  const pickPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  const date = `${pickPart('year')}-${pickPart('month')}-${pickPart('day')}`;

  return `${date}T${pickPart('hour')}:${pickPart('minute')}`;
}
