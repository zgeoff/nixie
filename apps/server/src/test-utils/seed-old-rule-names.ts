import { withWriteTransaction } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { sql } from 'kysely';
import { z } from 'zod';
import type { OldRuleRow } from './build-old-rule-row';
import { toCanonical } from './build-old-rule-row';

const recordSchema = z.record(z.string(), z.unknown());

// Puts every stored rule back in the form an earlier release wrote, which the row builder gives: each
// rule version and each snapshot holds the old form, and each table that names a rule holds its
// old hash.
export async function seedOldRuleNames(
  writer: Writer,
  buildOldRow: (form: Record<string, unknown>) => OldRuleRow | null,
): Promise<void> {
  await withWriteTransaction(writer, async (tx) => {
    await sql`pragma defer_foreign_keys = on`.execute(tx);

    const versionResult = await sql`select rule_hash, rule from rule_versions`.execute(tx);

    const versions = z
      .object({ rule_hash: z.string(), rule: z.string() })
      .array()
      .parse(versionResult.rows);

    for (const version of versions) {
      const old = buildOldRow(recordSchema.parse(JSON.parse(version.rule)));

      if (old === null) {
        continue;
      }

      const oldHash = old.hash;
      const hash = version.rule_hash;

      await sql`update rule_versions set rule_hash = ${oldHash}, rule = ${JSON.stringify(old.form)}
        where rule_hash = ${hash}`.execute(tx);

      await sql`update rules set rule_hash = ${oldHash} where rule_hash = ${hash}`.execute(tx);

      await sql`update rule_revisions set rule_hash = ${oldHash}
        where rule_hash = ${hash}`.execute(tx);

      await sql`update definition_rules set rule_hash = ${oldHash}
        where rule_hash = ${hash}`.execute(tx);

      await sql`update seeded_rules set rule_hash = ${oldHash}
        where rule_hash = ${hash}`.execute(tx);

      await sql`update snapshot_rules set rule_hash = ${oldHash}
        where rule_hash = ${hash}`.execute(tx);
    }

    const snapshotResult = await sql`select snapshot_hash, form from definition_snapshots`.execute(
      tx,
    );

    const snapshots = z
      .object({ snapshot_hash: z.string(), form: z.string() })
      .array()
      .parse(snapshotResult.rows);

    for (const snapshot of snapshots) {
      const form = z
        .object({ policy: z.looseObject({ rules: z.array(recordSchema) }) })
        .loose()
        .parse(JSON.parse(snapshot.form));

      const rules = form.policy.rules.map((entry) => {
        const rule = recordSchema.parse(entry['rule']);

        return { ...entry, rule: buildOldRow(rule)?.form ?? rule };
      });

      const text = toCanonical({ ...form, policy: { ...form.policy, rules } });

      await sql`update definition_snapshots set form = ${text}
        where snapshot_hash = ${snapshot.snapshot_hash}`.execute(tx);
    }
  });
}
