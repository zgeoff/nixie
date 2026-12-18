const LOCAL_DATE = /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})$/u;

// YYYY-MM-DD, and a day the calendar has.
export function isLocalDate(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  const groups = LOCAL_DATE.exec(value)?.groups;

  const date = new Date(`${value}T00:00:00Z`);

  return (
    groups !== undefined &&
    !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === Number(groups['year']) &&
    date.getUTCMonth() + 1 === Number(groups['month']) &&
    date.getUTCDate() === Number(groups['day'])
  );
}
