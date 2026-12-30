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

  const checked = checkSchedule(when.schedule, facts);

  return checked.status === 'ok'
    ? undefined
    : {
        kind: 'invalid',
        path: ['when', 'schedule', ...checked.path.split('.')],
        message: checked.sentence,
      };
}
