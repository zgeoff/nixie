import { sql } from 'kysely';
import type { Migration } from '../types';

// The last check of a group comes from no record, so it moves out of the group's projection table,
// which a rebuild clears and folds again from records. The old column stays, always null, so an
// older build still reads the table and the oldest reader stays where it was.
export const suggestedRuleChecksMigration: Migration = {
  name: 'keep the last check of a suggested rule group out of its projection',
  up: async (tx) => {
    await sql`create table if not exists suggested_rule_checks (
      group_hash text primary key,
      checked_sequence integer not null
    ) strict`.execute(tx);

    await sql`insert or ignore into suggested_rule_checks (group_hash, checked_sequence)
      select group_hash, checked_sequence from suggested_rule_groups
      where checked_sequence is not null`.execute(tx);

    await sql`update suggested_rule_groups set checked_sequence = null
      where checked_sequence is not null`.execute(tx);

    await sql`update projection_changes set row = json_set(row, '$.checked_sequence', null)
      where projection = 'suggested_rule_groups'
        and json_extract(row, '$.checked_sequence') is not null`.execute(tx);
  },
};
