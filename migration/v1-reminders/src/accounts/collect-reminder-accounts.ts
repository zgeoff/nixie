import type { TableAccount } from '@heynixie/v1-import/extension';
import type { ReminderPlan, V1ReminderSource } from '../types.ts';

export const claimedTables = [
  'reminders',
  'reminder_versions',
  'reminder_moves',
  'trigger_definitions',
  'trigger_keys',
  'trigger_sources',
] as const;

// A reminder and its current version count as imported, and each row the plan left out counts as
// skipped. A row the plan neither imports nor lists is in neither count, so the import refuses it.
export function collectReminderAccounts(
  source: V1ReminderSource,
  plan: ReminderPlan,
): Record<string, TableAccount> {
  const importedIDs = new Set(plan.reminders.map((reminder) => reminder.reminderID));

  const importedHashes = new Set(
    source.reminders
      .filter((row) => importedIDs.has(row.reminder_id))
      .map((row) => row.reminder_hash),
  );

  const importedVersions = source.versions.filter((version) =>
    importedHashes.has(version.reminder_hash),
  ).length;

  const imported: Readonly<Record<string, number>> = {
    reminders: plan.reminders.length,
    reminder_versions: importedVersions,
  };

  return Object.fromEntries(
    claimedTables.map((table) => [
      table,
      {
        kind: 'rows',
        imported: imported[table] ?? 0,
        skipped: sumExcluded(plan, table),
        pending: 0,
        unrepresentable: 0,
      },
    ]),
  );
}

function sumExcluded(plan: ReminderPlan, table: string): number {
  return plan.excluded
    .filter((entry) => entry.table === table)
    .reduce((total, entry) => total + entry.rows, 0);
}
