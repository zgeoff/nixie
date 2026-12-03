import { z } from 'zod';
import { repeatScheduleSchema } from './schedule-schema';

// The trigger a tool takes: a repeating schedule, or one time. An `at` may hold no offset, and the
// tool then reads it in the zone of the person nixie works for.
export const toolTriggerSchema = z
  .union([
    z
      .strictObject({ schedule: repeatScheduleSchema })
      .describe(
        'A repeating schedule, such as {"schedule":{"repeat":{"frequency":"daily","at":["08:00"]}}}.',
      ),
    z
      .strictObject({
        at: z.iso
          .datetime({ offset: true, local: true })
          .describe(
            'The one time it fires, in ISO 8601, such as 2026-12-24T09:00:00+11:00. A time ' +
              'with no offset is read in the zone of the person nixie works for.',
          ),
      })
      .describe('One time, such as {"at":"2026-12-24T09:00:00"}.'),
  ])
  .describe('When it fires: a repeating schedule, or one time.');
