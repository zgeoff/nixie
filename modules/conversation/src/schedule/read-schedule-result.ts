import type { SubjectID } from '@heynixie/kernel';
import { formatTiming } from '@heynixie/timers';
import { toScheduleTimerKey } from './to-schedule-timer-key.ts';
import type { SchedulePorts, ScheduleReadTx, ScheduleWhen } from './types.ts';

interface ScheduleResultInput {
  readonly scheduleID: SubjectID<'conversation.schedule'>;
  readonly when: ScheduleWhen;
  readonly isHeld?: boolean;
}

export async function readScheduleResult(
  tx: ScheduleReadTx,
  ports: Pick<SchedulePorts, 'timers' | 'readZone'>,
  input: ScheduleResultInput,
) {
  const zone = await ports.readZone(tx.wired);

  const timing = formatTiming(input.when, zone);

  const next =
    input.isHeld === true
      ? []
      : await ports.timers.readNext(tx.wired, toScheduleTimerKey(input.scheduleID), 3);

  return { scheduleID: input.scheduleID, timing, next: [...next] };
}
