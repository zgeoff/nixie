import { z } from 'zod';
import { repeatScheduleSchema } from './schedule-schema';

// Keep ISO validation on the server. The model already sees the date formats, so omit the
// generated patterns here without changing the schedule in the public API.
const repeat = repeatScheduleSchema.shape.repeat;

const schedule = repeatScheduleSchema
  .extend({
    repeat: repeat
      .extend({
        starts: repeat.shape.starts.meta({ pattern: undefined }),
      })
      .describe('When to repeat.'),
  })
  .describe('A repeating schedule.');

export const toolTriggerSchema = z
  .union([
    z
      .strictObject({ schedule })
      .describe('For example, {"schedule":{"repeat":{"frequency":"daily","at":["08:00"]}}}.'),
    z.strictObject({
      at: z.iso
        .datetime({ offset: true, local: true })
        .meta({ pattern: undefined })
        .describe(
          'One time in ISO 8601, such as 2026-12-24T09:00:00+11:00. No offset means the home zone.',
        ),
    }),
  ])
  .describe('When to fire, once or on a schedule.');
