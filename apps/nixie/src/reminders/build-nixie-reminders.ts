import { reminders } from '@heynixie/reminders';
import type { ReminderOptions } from '@heynixie/reminders';

export type NixieRemindersOptions = ReminderOptions;

// Reminders as the standard distribution wires them. Its timers come from the timers service,
// which the plan turns on, so nothing here wires a timer.
export function buildNixieReminders(options: NixieRemindersOptions) {
  const remind = reminders(options);

  return { features: [remind.feature] as const };
}
