import type { Migration } from '@heynixie/kernel';

// Nothing reads these tables or this column. The events that filled them stay in the log.
export function buildDropTaskGrantsMigration(): Migration {
  return {
    name: 'drop-rule-task-grants',
    up: async (db) => {
      await db.schema.dropTable('rules_task_rules').execute();
      await db.schema.dropTable('rules_grant_offers').execute();
      await db.schema.alterTable('rules_lapses').dropColumn('at_ms').execute();
    },
  };
}
