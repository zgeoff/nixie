import { SCHEDULE_SUBJECT } from './schedule-content.ts';
import { SCHEDULE_KINDS } from './schedule-projection.ts';
import { toScheduleTimerKey } from './to-schedule-timer-key.ts';
import type { SchedulePorts, ScheduleWriteTx } from './types.ts';

export async function writeScheduleCancelled(
  tx: ScheduleWriteTx,
  timers: SchedulePorts['timers'],
  scheduleID: string,
): Promise<void> {
  const subject = { type: SCHEDULE_SUBJECT, id: scheduleID } as const;

  await timers.cancel(tx.wired, toScheduleTimerKey(scheduleID));
  await tx.append({ kind: SCHEDULE_KINDS.cancelled, subject });
  await tx.withdrawQuestions(subject);
}
