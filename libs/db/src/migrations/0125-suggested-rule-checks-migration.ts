import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// The last check of a group comes from no record, so it leaves the group's projection table, which a
// rebuild folds again from records, and its change snapshots. An older build reads the column, so
// the oldest reader rises to this one.
export const suggestedRuleChecksMigration: Migration = {
  name: 'keep the last check of a suggested rule group out of its projection',
  up: async (tx) => {
    await sql`create table if not exists suggested_rule_checks (
      group_hash text primary key,
      checked_sequence integer not null
    ) strict`.execute(tx);

    const columns = await readQueryRows(
      sql`select name from pragma_table_info('suggested_rule_groups')`,
      tx,
      z.object({ name: z.string() }),
    );

    if (!columns.some((column) => column.name === 'checked_sequence')) {
      return;
    }

    await sql`insert or ignore into suggested_rule_checks (group_hash, checked_sequence)
      select group_hash, checked_sequence from suggested_rule_groups
      where checked_sequence is not null`.execute(tx);

    await sql`alter table suggested_rule_groups drop column checked_sequence`.execute(tx);

    await sql`update projection_changes set row = json_remove(row, '$.checked_sequence')
      where projection = 'suggested_rule_groups' and row is not null`.execute(tx);
  },
};
