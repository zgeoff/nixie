import { defineFeature, done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { buildTimeReading } from './build-time-reading.ts';
import { isTimeZone } from './is-time-zone.ts';
import type { TimeOptions } from './types.ts';

const timeNowOutputSchema = z.strictObject({
  utc: z.string(),
  local: z.string(),
  weekday: z.string(),
  timeZone: z.string(),
  nowMs: z.int(),
});

const timeNowRefusalSchema = z.strictObject({ code: z.literal('unknown-zone'), zone: z.string() });

// The time now, in UTC and in the owner's zone, for a model that has no clock of its own.
export function time(options: TimeOptions) {
  const zone = options.zone();

  if (!isTimeZone(zone)) {
    throw new RangeError(`set zone to an IANA zone, such as Australia/Sydney: ${zone}`);
  }

  const kit = defineFeature<object>()({ name: 'time', subjects: {}, migrations: [] });

  const now = kit.operation({
    description:
      'Returns the current time as utc, in ISO 8601, and as local, in ISO 8601 with its UTC ' +
      'offset, with the local weekday, timeZone, the IANA zone, and nowMs, the same moment in ' +
      'milliseconds since 1970-01-01T00:00Z. Call it whenever an answer depends on the date or ' +
      'the time, such as today, tomorrow, or how long until a time, and before you set a ' +
      'reminder. local uses the configured zone, which may not be where the owner is.',
    input: z.strictObject({}),
    output: timeNowOutputSchema,
    refusal: timeNowRefusalSchema,
    describeRefusal: (refusal) =>
      `The time zone setting is ${refusal.zone}, which is not an IANA zone, such as Australia/Sydney.`,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read the time', fields: [] }),
    sources: () => [],
    apply: (tx) => {
      const current = options.zone();

      return isTimeZone(current)
        ? done(buildTimeReading(tx.nowMs, current))
        : refuse({ code: 'unknown-zone', zone: current });
    },
  });

  return kit.feature({ operations: { 'time.now': now } });
}
