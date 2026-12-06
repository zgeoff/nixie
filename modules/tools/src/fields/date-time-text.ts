import invariant from 'tiny-invariant';
import { z } from 'zod';
import { isDateTime } from '../schema/is-date-time';

// A date-time checked by the rule that checks the JSON Schema `date-time` format, so the derived
// schema and the check take the same texts. It parses to the one form `Date.parse` reads, with a
// leap second read as the second before it.
export function dateTimeText(): z.ZodPipe<z.ZodString, z.ZodTransform<string, string>> {
  return z
    .string()
    .superRefine((text, context) => {
      if (!isDateTime(text)) {
        context.addIssue({ code: 'invalid_format', format: 'datetime', input: text });
      }
    })
    .meta({ format: 'date-time' })
    .transform(toReadableDateTime);
}

const dateTimeParts =
  /^(?<date>[^T]+)T(?<clock>\d\d:\d\d):(?<second>\d\d)(?<fraction>[^Z+-]*)(?:Z|(?<sign>[+-])(?<hour>\d\d):?(?<minute>\d\d)?)$/u;

function toReadableDateTime(text: string): string {
  const groups = dateTimeParts.exec(text.toUpperCase().replace(/\s/u, 'T'))?.groups;

  invariant(groups, 'a text that passed the date-time check splits into its parts');

  const second = groups['second'] === '60' ? '59' : groups['second'];
  const sign = groups['sign'];
  const zone = sign === undefined ? 'Z' : `${sign}${groups['hour']}:${groups['minute'] ?? '00'}`;

  return `${groups['date']}T${groups['clock']}:${second}${groups['fraction']}${zone}`;
}
