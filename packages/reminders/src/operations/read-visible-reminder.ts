import type { WriteTx } from '@heynixie/core';
import { parseReminderRow } from '../state/parse-reminder-row.ts';
import type { ReminderRow } from '../types.ts';

// An actor with role owner sees every reminder; any other actor sees only the ones it set.
export function readVisibleReminder(tx: WriteTx, reminderID: string): ReminderRow | undefined {
  const seesAll = tx.actor.role === 'owner' ? 1 : 0;

  const row = tx.get(
    'SELECT * FROM reminders_items WHERE reminder_id = ? AND (? = 1 OR owner_id = ?)',
    reminderID,
    seesAll,
    tx.actor.actorID,
  );

  return row === undefined ? undefined : parseReminderRow(row);
}
