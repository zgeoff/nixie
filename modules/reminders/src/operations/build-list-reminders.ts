import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseListRemindersInput } from '../inputs/parse-list-reminders-input.ts';
import { parseReminderRow } from '../state/parse-reminder-row.ts';
import { readReminderView } from '../state/read-reminder-view.ts';
import type { ListRemindersInput, ReminderView } from '../types.ts';

export function buildListReminders(): Operation<ListRemindersInput, ReminderView[]> {
  return operation<ListRemindersInput, ReminderView[]>({
    parse: parseListRemindersInput,
    run(tx, input) {
      const seesAll = tx.actor.role === 'owner' ? 1 : 0;
      const includesSettled = input.include === 'all' ? 1 : 0;

      return tx
        .all(
          `SELECT * FROM reminders_items
            WHERE (? = 1 OR owner_id = ?) AND (? = 1 OR state IN ('scheduled', 'waiting', 'failing'))
            ORDER BY due_at_ms, created_at_ms, reminder_id`,
          seesAll,
          tx.actor.actorID,
          includesSettled,
        )
        .map((row) => readReminderView(tx, parseReminderRow(row)));
    },
  });
}
