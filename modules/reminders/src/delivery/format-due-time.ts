// The time a reminder was set for as v1 showed it to the model, in the owner's zone, with the year
// only when it is not the current one there: "Sat 8 May, 18:00, Sydney".
export function formatDueTime(dueAtMs: number, zone: string, nowMs: number): string {
  const due = splitParts(dueAtMs, zone);
  const year = due.year === splitParts(nowMs, zone).year ? '' : ` ${due.year}`;
  const city = (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ');

  return `${due.weekday} ${due.day} ${due.month}${year}, ${due.hour}:${due.minute}, ${city}`;
}

type Part = 'weekday' | 'day' | 'month' | 'year' | 'hour' | 'minute';

function splitParts(atMs: number, zone: string): Readonly<Record<Part, string>> {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(atMs);

  const readPart = (type: Part): string => parts.find((part) => part.type === type)?.value ?? '';

  return {
    weekday: readPart('weekday'),
    day: readPart('day'),
    month: readPart('month'),
    year: readPart('year'),
    hour: readPart('hour'),
    minute: readPart('minute'),
  };
}
