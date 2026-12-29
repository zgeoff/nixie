import type { ReminderDestination, ReminderRow } from '../types.ts';

export function pickReminderDestination(
  row: ReminderRow,
  legacy: ReminderDestination | null,
): ReminderDestination | null {
  return row.thread_id === null ? legacy : { threadID: row.thread_id };
}
