import { UnwordableError } from '../unwordable-error.ts';

// The last moment, either side of 1970, that a date can hold.
const MAX_DATE_MS = 8.64e15;

// A moment in ISO 8601 in the zone, with its UTC offset. A shown one, as a model reads it, adds the
// weekday, such as 2027-01-01T09:00:00+11:00 (Friday). Milliseconds show when there are any, so the
// time can be copied back as an input and name the same millisecond.
export function renderZonedTime(
  atMs: number,
  zone: string,
  style: 'shown' | 'exact' = 'shown',
): string {
  if (!(Math.abs(atMs) <= MAX_DATE_MS)) {
    throw new UnwordableError('a time falls outside every date there is');
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'long',
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  }).formatToParts(new Date(atMs));

  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';

  // Intl's longOffset names UTC itself GMT, and every other offset GMT+hh:mm or GMT-hh:mm, with
  // seconds for a zone's local mean time before standard time.
  const offset = part('timeZoneName').replace(/^GMT$/u, 'GMT+00:00').replace(/^GMT/u, '');
  const milliseconds = ((atMs % 1000) + 1000) % 1000;
  const fraction = milliseconds === 0 ? '' : `.${String(milliseconds).padStart(3, '0')}`;

  const exact =
    `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}` +
    `${fraction}${offset}`;

  return style === 'exact' ? exact : `${exact} (${part('weekday')})`;
}
