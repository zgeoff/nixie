import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { buildTimeReading } from '../build-time-reading.ts';
import { isTimeZone } from '../is-time-zone.ts';
import type { CreateTimeOptions, TimeScope } from '../types.ts';

const timeNowOutputSchema = z.strictObject({
  utc: z.string(),
  local: z.string(),
  weekday: z.string(),
  timeZone: z.string(),
  timeZoneFrom: z.enum(['message', 'settings']),
  nowMs: z.int(),
});

const timeNowRefusalSchema = z.strictObject({ code: z.literal('unknown-zone'), zone: z.string() });

// The time now, in UTC and in the user's zone, for a model that has no clock of its own.
export function buildTimeNow(
  ports: Pick<CreateTimeOptions, 'readZone' | 'readZoneSource'>,
): Operation<
  TimeScope,
  Record<string, never>,
  z.infer<typeof timeNowOutputSchema>,
  z.infer<typeof timeNowRefusalSchema>
> {
  return {
    description:
      'Returns the current time as utc, in ISO 8601, and as local, in ISO 8601 with its UTC ' +
      'offset, with the local weekday, timeZone, the IANA zone, and nowMs, the same moment in ' +
      'milliseconds since 1970-01-01T00:00Z. Call it whenever an answer depends on the date or ' +
      'the time, such as today, tomorrow, or how long until a time, and before you set a ' +
      'reminder. timeZoneFrom is message when the zone is that of the newest message {{ owner.name }} ' +
      'sent, and settings when no message carried one, so {{ owner.name }} may be elsewhere.',
    input: z.strictObject({}),
    output: timeNowOutputSchema,
    refusal: timeNowRefusalSchema,
    describeRefusal: (refusal) =>
      `The time zone setting is ${refusal.zone}, which is not an IANA zone, such as Australia/Sydney.`,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read the time', fields: [] }),
    sources: () => [],
    apply: async (tx) => {
      const current = await ports.readZone(tx.wired);

      return isTimeZone(current)
        ? done({
            ...buildTimeReading(tx.nowMs, current),
            timeZoneFrom: await ports.readZoneSource(tx.wired),
          })
        : refuse({ code: 'unknown-zone' as const, zone: current });
    },
  };
}
