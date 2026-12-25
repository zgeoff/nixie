// The date at an instant in an IANA zone, such as 2026-11-04. It throws for a zone that isn't one.
export function toZonedDate(atMs: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(atMs);

  const pickPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  return `${pickPart('year')}-${pickPart('month')}-${pickPart('day')}`;
}
