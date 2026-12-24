import type { ReadTx } from '@heynixie/kernel';
import { readReminderContent } from '../state/read-reminder-content.ts';
import type { ReminderContent, ReminderPorts, ReminderRow, RemindersScope } from '../types.ts';
import { WAITING_KINDS, readWaitingReminder } from './read-waiting-reminder.ts';
import type { Found } from './read-waiting-reminder.ts';
import { NO_NEXT_TIME, UNREADABLE } from './reminder-refusal.ts';

export const MOVABLE_KINDS = [
  ...WAITING_KINDS,
  'comes-once',
  'unreadable',
  'no-next-time',
] as const;

export type MovableReminder = Found<
  { readonly row: ReminderRow; readonly content: ReminderContent },
  (typeof MOVABLE_KINDS)[number]
>;

// The repeat whose next time a skip drops or a snooze moves, or the refusal to hand back.
export async function readMovableReminder(
  tx: ReadTx<RemindersScope>,
  ports: Pick<ReminderPorts, 'timers'>,
  reminderID: string,
): Promise<MovableReminder> {
  const found = await readWaitingReminder(tx, reminderID);

  if (found.kind === 'refused') {
    return found;
  }

  const row = found.row;

  if (row.repeats === 0) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'comes-once',
        sentence:
          'That is a one-time reminder. Use reminders_edit to move it, or reminders_cancel to drop it.',
      },
    };
  }

  const content = await readReminderContent(tx, row);

  if (content === null) {
    return { kind: 'refused', refusal: UNREADABLE };
  }

  const next = await ports.timers.readNext(tx.wired, row.reminder_id, 1);

  return next.length === 0
    ? { kind: 'refused', refusal: NO_NEXT_TIME }
    : { kind: 'found', row, content };
}
