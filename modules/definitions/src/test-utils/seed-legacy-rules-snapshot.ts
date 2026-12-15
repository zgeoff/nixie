import type { Kysely } from 'kysely';
import { sql } from 'kysely';

// A snapshot of a release that listed, under `legacyRules`, the allow rules it read as the 3
// keywords. It adds that list to the form of every stored snapshot.
export async function seedLegacyRulesSnapshot(
  db: Kysely<unknown>,
  ruleIDs: readonly string[],
): Promise<void> {
  await sql`update definition_snapshots
    set form = json_set(form, '$.policy.legacyRules', json(${JSON.stringify(ruleIDs)}))`.execute(
    db,
  );
}
