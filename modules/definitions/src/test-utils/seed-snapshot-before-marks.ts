import type { Kysely } from 'kysely';
import { sql } from 'kysely';

// Rewrites every stored snapshot as a release before the marks wrote it: with no list of the allow
// rules that name no destinations. The seed reads such a snapshot as one from before the upgrade.
export async function seedSnapshotBeforeMarks(db: Kysely<unknown>): Promise<void> {
  await sql`update definition_snapshots set form = json_remove(form, '$.policy.legacyRules')`.execute(
    db,
  );
}
