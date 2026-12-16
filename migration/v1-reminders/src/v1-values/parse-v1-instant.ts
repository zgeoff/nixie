const instantPattern =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})T(?<hour>\d{2}):(?<minute>\d{2})(?::(?<second>\d{2})(?:\.\d+)?)?(?:Z|[+-](?<offsetHours>\d{2}):(?<offsetMinutes>\d{2}))$/u;

// v1 accepts only an ISO 8601 date-time with Z or an offset, and only a real calendar date, so a
// value such as February 30 is damage that JavaScript's lenient parser would roll into March.
export function parseV1Instant(text: string): number | null {
  const groups = instantPattern.exec(text)?.groups;

  if (groups === undefined) {
    return null;
  }

  const year = Number(groups['year']);
  const month = Number(groups['month']);
  const day = Number(groups['day']);
  const hour = Number(groups['hour']);
  const minute = Number(groups['minute']);
  const second = Number(groups['second'] ?? '0');
  const offsetHours = Number(groups['offsetHours'] ?? '0');
  const offsetMinutes = Number(groups['offsetMinutes'] ?? '0');

  const calendar = new Date(Date.UTC(year, month - 1, day));

  const isRealDate =
    calendar.getUTCFullYear() === year &&
    calendar.getUTCMonth() === month - 1 &&
    calendar.getUTCDate() === day;

  const isRealTime =
    hour < 24 && minute < 60 && second < 60 && offsetHours < 24 && offsetMinutes < 60;

  const dueAtMs = Date.parse(text);

  return isRealDate && isRealTime && Number.isSafeInteger(dueAtMs) ? dueAtMs : null;
}
