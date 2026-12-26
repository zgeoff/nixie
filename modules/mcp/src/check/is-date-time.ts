import { format } from '@cfworker/json-schema';
import { isTime } from './is-time.ts';

const dateTimeSeparator = /t|\s/iu;

// Whether a text is a date-time as a JSON Schema `date-time` format reads it: RFC 3339, with a
// lower-case t or z, or a space between the date and the time, taken too.
export function isDateTime(text: string): boolean {
  const [date, time, extra] = text.split(dateTimeSeparator);

  return (
    date !== undefined &&
    time !== undefined &&
    extra === undefined &&
    format['date']?.(date) === true &&
    isTime(time)
  );
}
