import type { Schedule } from '../schedule/types.ts';
import { buildTrigger } from './build-trigger.ts';

// A schedule from its plain shape, with the defaults the parser fills.
export function buildSchedule(value: unknown): Schedule {
  const trigger = buildTrigger({ schedule: value });

  if (!('schedule' in trigger)) {
    throw new Error('a schedule trigger came back as a one-shot');
  }

  return trigger.schedule;
}
