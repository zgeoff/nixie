import { format } from '@cfworker/json-schema';

// An MCP server writes a time's offset as +0000 as often as +00:00; cfworker accepts only the
// second, and its one shared table serves every schema. With no prototype, a format named like
// hasOwnProperty finds no inherited method to run.
export function installStringFormats(): void {
  Object.setPrototypeOf(format, null);
  Object.assign(format, { time: isTime, 'date-time': isDateTime, byte: isByte });
}

const timePattern =
  /^(?<hour>\d\d):(?<minute>\d\d):(?<second>\d\d(?:\.\d+)?)(?<zone>z|(?<sign>[+-])(?<zoneHour>\d\d)(?::?(?<zoneMinute>\d\d))?)?$/iu;

function isTime(text: string): boolean {
  const groups = timePattern.exec(text)?.groups;

  if (groups === undefined) {
    return false;
  }

  const hour = Number(groups['hour']);
  const minute = Number(groups['minute']);
  const second = Number(groups['second']);
  const zoneSign = groups['sign'] === '-' ? -1 : 1;
  const zoneHour = Number(groups['zoneHour'] ?? 0);
  const zoneMinute = Number(groups['zoneMinute'] ?? 0);

  if (zoneHour > 23 || zoneMinute > 59 || groups['zone'] === undefined) {
    return false;
  }

  if (hour <= 23 && minute <= 59 && second < 60) {
    return true;
  }

  const utcMinute = minute - zoneMinute * zoneSign;
  const utcHour = hour - zoneHour * zoneSign - (utcMinute < 0 ? 1 : 0);

  return (
    (utcHour === 23 || utcHour === -1) && (utcMinute === 59 || utcMinute === -1) && second < 61
  );
}

const dateTimeSeparator = /t|\s/iu;

function isDateTime(text: string): boolean {
  const [date, time, extra] = text.split(dateTimeSeparator);

  return (
    date !== undefined &&
    time !== undefined &&
    extra === undefined &&
    format['date']?.(date) === true &&
    isTime(time)
  );
}

const bytePattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/mu;

function isByte(text: string): boolean {
  return bytePattern.test(text);
}
