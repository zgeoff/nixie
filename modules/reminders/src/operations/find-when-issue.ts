import type { InvalidInput } from '@heynixie/kernel';
import { checkSchedule } from '@heynixie/timers';
import type { ReminderWhen } from '../types.ts';
import { PAST } from './reminder-refusal.ts';

export interface WhenFacts {
  readonly nowMs: number;

  // The user's IANA zone.
  readonly zone: string;
  readonly minGapMinutes: number;
}

// What is wrong with the time asked for, at the field to change, or null: one that has passed, or a
// schedule whose times never come or come too close together.
export function findWhenIssue(when: ReminderWhen, facts: WhenFacts): InvalidInput | null {
  if ('at' in when) {
    return when.at > facts.nowMs
      ? null
      : { kind: 'invalid', path: ['when', 'at'], message: PAST.sentence };
  }

  const checked = checkSchedule(when.schedule, {
    nowMs: facts.nowMs,
    ownerZone: facts.zone,
    minGapMinutes: facts.minGapMinutes,
  });

  return checked.status === 'ok'
    ? null
    : {
        kind: 'invalid',
        path: ['when', 'schedule', ...checked.path.split('.')],
        message: checked.sentence,
      };
}
