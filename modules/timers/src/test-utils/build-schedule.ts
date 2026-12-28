import { scheduleSchema } from '../schedule/schedule-schema.ts';
import type { Schedule } from '../schedule/types.ts';

export function buildSchedule(value: unknown): Schedule {
  return scheduleSchema.parse(value);
}
