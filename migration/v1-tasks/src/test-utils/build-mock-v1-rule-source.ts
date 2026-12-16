import type { V1RuleSource } from '../types';

// A v1 rule source that holds each given rule in force, as the owner approved it in one change on
// 1 December 2026, with the given tables in place of the ones it builds.
export function buildMockV1RuleSource(
  inForce: readonly Readonly<{ id: string } & Record<string, unknown>>[] = [],
  tables: Partial<V1RuleSource> = {},
): V1RuleSource {
  return {
    rules: inForce.map((rule) => ({
      rule_id: rule.id,
      rule_hash: `hash-${rule.id}`,
      origin: 'nixie',
    })),
    changes: inForce.map((rule) => ({
      change_id: `change-${rule.id}`,
      rule_id: rule.id,
      rule_hash: `hash-${rule.id}`,
      state: 'in_force',
      changed_by: 'owner',
      reason: 'Approved for the task weekly-seed-check',
      changed_at: Date.UTC(2026, 11, 1),
    })),
    versions: inForce.map((rule) => ({ rule_hash: `hash-${rule.id}`, rule: JSON.stringify(rule) })),
    folderRules: [],
    historyRows: { rule_revisions: 0, snapshot_rules: 0, seeded_rules: 0, rule_fires: 0 },
    ...tables,
  };
}
