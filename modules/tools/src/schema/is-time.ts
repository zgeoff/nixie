const timePattern =
  /^(?<hour>\d\d):(?<minute>\d\d):(?<second>\d\d(?:\.\d+)?)(?<zone>z|(?<sign>[+-])(?<zoneHour>\d\d)(?::?(?<zoneMinute>\d\d))?)?$/iu;

// Whether a text is a time of day with an offset, as a JSON Schema `time` format reads it. The
// offset may be written +0000 or +00 as well as +00:00, and a leap second counts at the last minute
// of a UTC day.
export function isTime(text: string): boolean {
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

  if (
    hour > 23 ||
    minute > 59 ||
    zoneHour > 23 ||
    zoneMinute > 59 ||
    groups['zone'] === undefined
  ) {
    return false;
  }

  if (second < 60) {
    return true;
  }

  const utcMinute = minute - zoneMinute * zoneSign;
  const utcHour = hour - zoneHour * zoneSign - (utcMinute < 0 ? 1 : 0);

  return (
    (utcHour === 23 || utcHour === -1) && (utcMinute === 59 || utcMinute === -1) && second < 61
  );
}
