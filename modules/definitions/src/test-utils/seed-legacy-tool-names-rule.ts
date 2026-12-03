import { createHash } from 'node:crypto';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export interface LegacyToolNamesRule {
  readonly snapshotHash: string;
  readonly ruleID: string;
  readonly tools: readonly string[];
}

// A rule in force in a snapshot of the release before a rename, which lists tools by their old
// names. It returns the hash the rule was stored under.
export async function seedLegacyToolNamesRule(
  db: Kysely<unknown>,
  input: LegacyToolNamesRule,
): Promise<string> {
  const rule = JSON.stringify({ id: input.ruleID, outcome: 'allow', tools: input.tools });
  const ruleHash = createHash('sha256').update(rule).digest('hex');

  await sql`insert into personas (persona_version, instructions)
    values ('persona-legacy', '# Persona')`.execute(db);

  await sql`insert into definition_snapshots
    (snapshot_hash, persona_version, policy_hash, form, label, created_at)
    values (${input.snapshotHash}, 'persona-legacy', 'policy-legacy', '{}', 'legacy', 1)`.execute(
    db,
  );

  await sql`insert into rule_versions (rule_hash, rule) values (${ruleHash}, ${rule})`.execute(db);

  await sql`insert into rules (rule_id, revision, rule_hash, origin, created_at, updated_at)
    values (${input.ruleID}, 1, ${ruleHash}, 'nixie', 1, 1)`.execute(db);

  await sql`insert into snapshot_rules (snapshot_hash, rule_id, revision, rule_hash)
    values (${input.snapshotHash}, ${input.ruleID}, 1, ${ruleHash})`.execute(db);

  return ruleHash;
}
