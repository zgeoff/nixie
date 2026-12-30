import type { InvalidInput } from '@heynixie/kernel';
import { checkSchedule } from '@heynixie/timers';
import type { ScheduleWhen } from './types.ts';

interface TimeFacts {
  readonly nowMs: number;
  readonly ownerZone: string;
}

export function findScheduleTimeIssue(
  when: ScheduleWhen,
  facts: TimeFacts,
): InvalidInput | undefined {
  if ('at' in when) {
    return when.at > facts.nowMs && Number.isFinite(new Date(when.at).getTime())
      ? undefined
      : { kind: 'invalid', path: ['when', 'at'], message: 'Choose a future time.' };
  }

  const refusal = checkSchedule(when.schedule, facts);

  return refusal === null
    ? undefined
    : {
        kind: 'invalid',
        path: ['when', 'schedule', ...refusal.path.split('.')],
        message: refusal.sentence,
      };
}
