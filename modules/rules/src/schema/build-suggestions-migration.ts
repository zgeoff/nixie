import type { Migration } from '@heynixie/kernel';

// Each answer that counts toward a suggested rule, and each suggestion with how it ended. What an
// action did and what a suggestion proposes stay in their sealed events.
export function buildSuggestionsMigration(): Migration {
  return {
    name: 'create-rule-suggestions',
    up: async (db) => {
      await db.schema
        .createTable('rules_answers')
        .addColumn('answer_id', 'text', (column) => column.primaryKey())
        .addColumn('event_id', 'text', (column) => column.notNull())
        .addColumn('choice', 'text', (column) => column.notNull())
        .addColumn('answered_at_ms', 'integer', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex('rules_answers_answered')
        .on('rules_answers')
        .column('answered_at_ms')
        .execute();

      await db.schema
        .createTable('rules_suggestions')
        .addColumn('suggestion_id', 'text', (column) => column.primaryKey())
        .addColumn('event_id', 'text', (column) => column.notNull())
        .addColumn('answer_ids', 'text', (column) => column.notNull())
        .addColumn('ended', 'text')
        .addColumn('ended_at_ms', 'integer')
        .execute();
    },
  };
}
