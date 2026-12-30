import type { z } from 'zod';
import type { WaitClock } from '../types.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedReply } from './types.ts';

type ReminderScripts = Pick<
  z.output<typeof controlRoutes.addReply.input>,
  'reminder' | 'editReminder' | 'skipReminder' | 'snoozeReminder'
>;

type TimeScript = Pick<NonNullable<ReminderScripts['editReminder']>, 'inMinutes' | 'schedule'>;

// The calls of the reminder tools, in the order a set, an edit, a skip and a snooze make sense. A
// time counts from the call, because the clock can move while the reply waits in the queue.
export function buildReminderReplies(
  reply: ReminderScripts,
  clock: Pick<WaitClock, 'nowMs'>,
): ScriptedReply[] {
  const buildTime = (inMinutes: number) =>
    new Date(clock.nowMs() + inMinutes * 60_000).toISOString();

  const buildWhen = (time: TimeScript) => {
    if (time.inMinutes !== undefined) {
      return { when: { at: buildTime(time.inMinutes) } };
    }

    return time.schedule === undefined ? {} : { when: { schedule: time.schedule } };
  };

  const reminder = reply.reminder;
  const editReminder = reply.editReminder;
  const skipReminder = reply.skipReminder;
  const snoozeReminder = reply.snoozeReminder;

  return [
    ...(reminder === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'reminders_set',
              input: () => ({
                name: reminder.name,
                note: reminder.note,
                threadID: 'conversation',
                ...buildWhen(reminder),
              }),
            },
          },
        ]),
    ...(editReminder === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'reminders_edit',
              input: () => {
                const { inMinutes: _inMinutes, schedule: _schedule, ...words } = editReminder;

                return { ...words, ...buildWhen(editReminder) };
              },
            },
          },
        ]),
    ...(skipReminder === undefined
      ? []
      : [{ toolUse: { name: 'reminders_skip', input: { reminderID: skipReminder } } }]),
    ...(snoozeReminder === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'reminders_snooze',
              input: () => ({
                reminderID: snoozeReminder.reminderID,
                until: buildTime(snoozeReminder.inMinutes),
              }),
            },
          },
        ]),
  ];
}
