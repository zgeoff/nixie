import { done, field, refuse } from '@heynixie/kernel';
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
  nowMs: field.time(),
});

const timeNowRefusalSchema = z.strictObject({ code: z.literal('unknown-zone'), zone: z.string() });
const inputSchema = z.strictObject({});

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
      "Returns the current time in UTC and in local time, with the weekday and the time zone. Use it whenever an answer depends on the date or the time, such as today, tomorrow or how long until a time. The zone is the one from {{ owner.name }}'s newest message, so it follows them when they travel. When timeZoneFrom is settings, no message carried a zone, so {{ owner.name }} may be elsewhere.",
    input: inputSchema,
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
