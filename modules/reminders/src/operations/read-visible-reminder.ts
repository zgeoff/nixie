import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import type { ReminderOptions, ReminderRow, RemindersScope } from '../types.ts';

// The transaction of a check or an apply, which says who acts.
export interface ActorTx extends Pick<ReadTx<RemindersScope>, 'db'> {
  readonly action: Pick<ActionOrigin, 'actor'>;
}

// An actor that sees all, as the owner does, sees every reminder; any other actor sees only the
// ones it set.
export async function readVisibleReminder(
  tx: ActorTx,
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
