import type { Schedule } from '../schedule/types.ts';
import { buildTiming } from './build-timing.ts';

// A schedule from its plain shape, with the defaults the parser fills.
export function buildSchedule(value: unknown): Schedule {
  const timing = buildTiming({ schedule: value });

  if (!('schedule' in timing)) {
    throw new Error('a schedule timing came back as a one-shot');
  }

  return timing.schedule;
}
