// A time as an input of type datetime-local holds it, in the browser's own zone: 2027-05-08T09:30.
export function toLocalTime(atMs: number | null): string {
  if (atMs === null) {
    return '';
  }

  const zoneShiftMs = new Date(atMs).getTimezoneOffset() * 60_000;

  return new Date(atMs - zoneShiftMs).toISOString().slice(0, 16);
}
