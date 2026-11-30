import type { Log } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import { sql } from 'kysely';

// Moves the runtime change in force on a rule to a new version, as a seed that commits does.
export function seedMovedRuleVersion(log: Log, ruleID: string): Promise<void> {
  return withWriteTransaction(log.writer, async (tx) => {
    await sql`insert into rule_versions (rule_hash, rule)
      select 'moved-version', rule from rule_versions
      where rule_hash = (
        select rule_hash from runtime_rules
        where rule_id = ${ruleID} and state = 'in_force'
      )`.execute(tx);

    await sql`update runtime_rules set rule_hash = 'moved-version'
      where rule_id = ${ruleID} and state = 'in_force'`.execute(tx);
  });
}
