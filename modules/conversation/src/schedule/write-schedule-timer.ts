import invariant from 'tiny-invariant';
import { SCHEDULE_SUBJECT } from './schedule-content.ts';
import { toScheduleTimerKey } from './to-schedule-timer-key.ts';
import type { SchedulePorts, ScheduleWhen, ScheduleWriteTx } from './types.ts';

interface TimerTiming {
  readonly when: ScheduleWhen;
  readonly before?: ScheduleWhen;
}

export async function writeScheduleTimer(
  tx: ScheduleWriteTx,
  timers: SchedulePorts['timers'],
  scheduleID: string,
  timing: TimerTiming,
): Promise<void> {
  const key = toScheduleTimerKey(scheduleID);
  const when = timing.when;

  if (timing.before !== undefined && 'at' in timing.before !== 'at' in when) {
    await timers.cancel(tx.wired, key);
  }

  const timer = { key, payload: {}, subjects: [{ type: SCHEDULE_SUBJECT, id: scheduleID }] };

  if ('at' in when) {
    const result = await timers.at(tx.wired, { ...timer, dueAtMs: when.at });

    invariant(result.kind !== 'already-fired', 'A pending schedule must have an unfired timer.');
  } else {
    await timers.repeat(tx.wired, { ...timer, schedule: when.schedule });
  }
}
