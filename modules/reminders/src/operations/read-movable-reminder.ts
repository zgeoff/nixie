import type { ReadTx } from '@heynixie/kernel';
import type { ReminderPorts, RemindersScope } from '../types.ts';
import { WAITING_KINDS, readWaitingReminder } from './read-waiting-reminder.ts';
import type { Found, WaitingReminder } from './read-waiting-reminder.ts';
import { NO_NEXT_TIME } from './reminder-refusal.ts';

export const MOVABLE_KINDS = [...WAITING_KINDS, 'comes-once', 'no-next-time'] as const;

export type MovableReminder = Found<
  Omit<Extract<WaitingReminder, { readonly kind: 'found' }>, 'kind'>,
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

  if (found.row.repeats === 0) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'comes-once',
        sentence: 'That is a one-time reminder. Edit it to move it, or cancel it.',
      },
    };
  }

  const next = await ports.timers.readNext(tx.wired, found.row.reminder_id, 1);

  return next.length === 0 ? { kind: 'refused', refusal: NO_NEXT_TIME } : found;
}
