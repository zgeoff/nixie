import type { FeatureImporter, ImportReport, V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';

// Each v1 table of rules, with why the import writes nothing from its rows.
const TABLE_REASONS: Readonly<Record<string, string>> = {
  rules:
    "v2's rules are the starter rules of your distribution; the report lists each v1 rule in force",
  runtime_rules: 'a change to a rule; its records stay in imported history',
  rule_versions: 'the text of a rule; the records of its changes stay in imported history',
  definition_rules: "the definitions folder's index of its rules",
  rule_revisions: 'a revision of a rule; its records stay in imported history',
  snapshot_rules: "the rules of a snapshot of v1's definitions",
  seeded_rules: 'the rules that a v1 seed put in force',
  rule_fires: 'when a rule last decided a call; the counts of v2 start again',
  closed_rule_proposals:
    'a proposal of a rule that v1 closed; its records stay in imported history',
  suggested_rule_answers:
    'an answer to a rule that v1 suggested; its records stay in imported history',
  suggested_rule_checks: 'how far v1 had looked for rules to suggest',
  suggested_rule_groups: 'a group of asks that v1 suggested a rule for',
};

// Writes no rule. The report lists each v1 rule in force with its last change, so you can compare
// the list with the starter rules that you translated from them.
export function v1Rules(): FeatureImporter {
  return {
    name: 'rules',
    tables: Object.keys(TABLE_REASONS),
    check: () => Promise.resolve([]),
    run: (source) =>
      Promise.resolve(buildRuleReport(readRowCounts(source), readRulesInForce(source))),
    verify: () => Promise.resolve([]),
  };
}

interface RowCount {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

const ruleRowSchema = z.object({
  rule_id: z.string(),
  updated_at: z.number().int(),
  expires: z.string().nullable(),
});

type RuleRow = z.infer<typeof ruleRowSchema>;

function buildRuleReport(counted: readonly RowCount[], inForce: readonly RuleRow[]): ImportReport {
  return {
    counts: { 'rules.inForce': inForce.length },
    accounted: Object.fromEntries(
      counted.map((entry) => [
        entry.table,
        { kind: 'rows', imported: 0, skipped: entry.rows, pending: 0, unrepresentable: 0 },
      ]),
    ),
    excluded: counted.filter((entry) => entry.rows > 0),
    unseen: inForce.map((rule) => ({
      what: `v1 rule ${rule.rule_id}`,
      detail: `In force in v1, and last changed at ${new Date(rule.updated_at).toISOString()}. The import wrote no rule from it.`,
    })),
    byHand:
      inForce.length === 0
        ? []
        : [
            'Compare the v1 rules in force, which this report lists, with the starter rules of your distribution. Add each rule that is new or changed since you translated them.',
          ],
  };
}

function readRowCounts(source: V1Source): readonly RowCount[] {
  return Object.entries(TABLE_REASONS).map(([table, reason]) => {
    const row = source.get(`SELECT count(*) AS count FROM ${table}`);

    return { table, rows: z.object({ count: z.number().int() }).parse(row).count, reason };
  });
}

// A rule with no version is a removed one. A rule whose time ran out before v1 stopped held nothing.
// v1 reads the time with Date.parse, and SQLite rounds a part of a millisecond another way.
function readRulesInForce(source: V1Source): readonly RuleRow[] {
  return source
    .all(
      `SELECT rules.rule_id, rules.updated_at,
          json_extract(rule_versions.rule, '$.expires') AS expires
        FROM rules LEFT JOIN rule_versions ON rule_versions.rule_hash = rules.rule_hash
        WHERE rules.rule_hash IS NOT NULL
        ORDER BY rules.rule_id`,
    )
    .map((row) => ruleRowSchema.parse(row))
    .filter((rule) => rule.expires === null || Date.parse(rule.expires) > source.head.recordedAtMs);
}
