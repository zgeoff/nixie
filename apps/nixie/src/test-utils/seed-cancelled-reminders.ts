import { buildOwner } from '@heynixie/storage';
import { openInlineStore, throwHookFailure } from '@heynixie/store-sqlite/test-utils';

interface ReminderTables {
  reminders_items: { state: string };
}

// Nixie refuses a store with a reminder that still waits. A store that an earlier release saved with
// one is left as its user leaves it before the upgrade, with every waiting reminder cancelled.
export async function seedCancelledReminders(dataPath: string): Promise<void> {
  const reminders = buildOwner<ReminderTables>('reminders', []);

  const store = await openInlineStore(dataPath, { log: throwHookFailure });

  try {
    await store.withWriteTransaction(async (tx) => {
      await reminders
        .toTables(tx)
        .updateTable('reminders_items')
        .set({ state: 'cancelled' })
        .where('state', '=', 'scheduled')
        .execute();
    });
  } finally {
    await store.close();
  }
}
