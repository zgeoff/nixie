import { REMINDER_TIMER_TOPIC, reminders } from '@heynixie/reminders';
import type { ReminderOptions } from '@heynixie/reminders';
import { scheduling } from '@heynixie/scheduling';
import type { DueHandler } from '@heynixie/scheduling';
import invariant from 'tiny-invariant';

export interface NixieRemindersOptions extends Omit<ReminderOptions, 'timers'> {
  // The handler of each other timer topic, such as the tasks feature's jobs, so one scheduler runs
  // every timer in the distribution.
  readonly handlers: Readonly<Record<string, DueHandler>>;
}

// The reminder operations the assistant's tools reach, as v1's reminder tools did. Forgetting a
// reminder stays with the owner.
export const REMINDERS_REACH = [
  'reminders.set',
  'reminders.list',
  'reminders.reschedule',
  'reminders.cancel',
] as const;

// Scheduling and reminders as the standard distribution wires them: one scheduler, whose timers
// the reminders feature and every other topic's feature share, with reminders handling its own
// topic.
export function buildNixieReminders(options: NixieRemindersOptions) {
  if (REMINDER_TIMER_TOPIC in options.handlers) {
    throw new RangeError(
      `leave the ${REMINDER_TIMER_TOPIC} topic out of handlers; the reminders feature handles its own timers`,
    );
  }

  // Scheduling builds the timers that reminders needs, so reminders' handler arrives after it.
  let receive: DueHandler | null = null;

  const timing = scheduling({
    handlers: {
      ...options.handlers,
      [REMINDER_TIMER_TOPIC]: (tx, due) => {
        invariant(receive !== null, 'a reminder timer came due before reminders was built');

        return receive(tx, due);
      },
    },
  });

  const remind = reminders({
    timers: timing.timers,
    deliver: options.deliver,
    seesAll: options.seesAll,
  });

  receive = remind.onDue;

  return { features: [timing.feature, remind.feature] as const, timers: timing.timers };
}
