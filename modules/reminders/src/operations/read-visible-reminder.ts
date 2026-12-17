import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import type { ReminderOptions, ReminderRow, RemindersScope } from '../types.ts';

// An actor that sees all, as the owner does, sees every reminder; any other actor sees only the
// ones it set.
export async function readVisibleReminder(
  tx: Pick<ApplyTx<RemindersScope, NoIntent>, 'db' | 'action'>,
  reminderID: string,
  seesAll: ReminderOptions['seesAll'],
): Promise<ReminderRow | undefined> {
  const row = await tx.db
    .selectFrom('reminders_items')
    .selectAll()
    .where('reminder_id', '=', reminderID)
    .executeTakeFirst();

  if (row === undefined || seesAll(tx.action.actor) || row.owner_id === tx.action.actor.id) {
    return row;
  }

  return undefined;
}
