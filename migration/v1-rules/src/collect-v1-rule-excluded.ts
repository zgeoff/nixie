import { PLACE_BLOCK_RULE_IDS } from './constants.ts';
import type { Excluded, V1RuleSource } from './types.ts';

// The v1 rule rows the conversion reads and doesn't write as rules, each with its reason. A rule in
// force is accounted for in the conversion's changes and lists.
export function collectV1RuleExcluded(source: V1RuleSource, expired: number): readonly Excluded[] {
  const removed = source.rules.filter((rule) => rule.rule_hash === null).length;

  const placeBlocks = source.rules.filter(
    (rule) => rule.rule_hash !== null && PLACE_BLOCK_RULE_IDS.has(rule.rule_id),
  ).length;

  return [
    { table: 'rules', rows: expired, reason: 'an in-force rule that had expired by the import' },
    {
      table: 'rules',
      rows: removed,
      reason: 'a removed rule; its records stay in imported history',
    },
    {
      table: 'rules',
      rows: placeBlocks,
      reason: 'a list of blocked places; the places importer brings in each place it names',
    },
    {
      table: 'runtime_rules',
      rows: source.changes.length,
      reason:
        "a rule change; its records stay in imported history, and each converted rule's notes name its change",
    },
    {
      table: 'rule_versions',
      rows: source.versions.length,
      reason: 'a rule version; the conversion reads each version in force',
    },
    {
      table: 'definition_rules',
      rows: source.folderRules.length,
      reason:
        "the definitions folder's index of its rules; each converted rule's notes name its file",
    },
    {
      table: 'rule_revisions',
      rows: source.historyRows.rule_revisions,
      reason: 'a rule revision; its records stay in imported history',
    },
    {
      table: 'snapshot_rules',
      rows: source.historyRows.snapshot_rules,
      reason: "a v1 definitions snapshot's rule set; v2 keeps rules only as versioned items",
    },
    {
      table: 'seeded_rules',
      rows: source.historyRows.seeded_rules,
      reason: 'the rules a v1 seed put in force; the conversion reads the rules in force now',
    },
    {
      table: 'rule_fires',
      rows: source.historyRows.rule_fires,
      reason: 'when a rule last decided a call; v2 keeps no such time',
    },
    {
      table: 'closed_rule_proposals',
      rows: source.historyRows.closed_rule_proposals,
      reason:
        "a rule proposal v1 closed; v2's rule proposals are questions, and its records stay in imported history",
    },
    {
      table: 'suggested_rule_answers',
      rows: source.historyRows.suggested_rule_answers,
      reason:
        'an answer to a rule v1 suggested; v2 has not ported suggested rules yet, and its records stay in imported history',
    },
    {
      table: 'suggested_rule_checks',
      rows: source.historyRows.suggested_rule_checks,
      reason: 'how far v1 had looked for rules to suggest; v2 has not ported suggested rules yet',
    },
    {
      table: 'suggested_rule_groups',
      rows: source.historyRows.suggested_rule_groups,
      reason: 'a group of asks v1 suggested a rule for; v2 has not ported suggested rules yet',
    },
  ].filter((entry) => entry.rows > 0);
}
