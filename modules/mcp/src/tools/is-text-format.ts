import { z } from 'zod';

const url = z.url();

// The part of a day with its offset, which servers write as +00:00, +0000 or +00.
const TIME =
  /^(?:[01]\d|2[0-3]):[0-5]\d:(?:[0-5]\d|60)(?:\.\d+)?(?:z|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)$/iu;

const FORMATS: ReadonlyMap<string, z.ZodType> = new Map<string, z.ZodType>([
  ['date', z.iso.date()],
  ['time', z.string().regex(TIME)],
  ['date-time', z.string().refine(isDateTime)],
  ['duration', z.iso.duration()],
  ['email', z.email()],
  ['hostname', z.hostname()],
  ['ipv4', z.ipv4()],
  ['ipv6', z.ipv6()],
  ['uri', url],
  ['url', url],
  ['uuid', z.guid()],
]);

// Whether a text is written as a format that a form names. A format that nixie doesn't know is left to
// the server.
export function isTextFormat(text: string, format: string): boolean {
  return FORMATS.get(format)?.safeParse(text).success ?? true;
}

function isDateTime(text: string): boolean {
  const [date, time, ...rest] = text.split(/[t\s]/iu);

  return z.iso.date().safeParse(date).success && TIME.test(time ?? '') && rest.length === 0;
}
