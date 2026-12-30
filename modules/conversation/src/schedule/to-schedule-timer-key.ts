export const SCHEDULE_TIMER_PREFIX = 'schedule/';

export function toScheduleTimerKey(scheduleID: string): string {
  return `${SCHEDULE_TIMER_PREFIX}${scheduleID}`;
}
