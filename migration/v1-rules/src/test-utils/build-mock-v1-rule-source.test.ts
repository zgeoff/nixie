import { expect, test } from 'bun:test';
import { buildMockV1RuleSource } from './build-mock-v1-rule-source.ts';

test('it holds each rule in force under one change the owner approved', () => {
  expect(buildMockV1RuleSource([{ id: 'no-mail', outcome: 'deny' }])).toStrictEqual({
    rules: [{ rule_id: 'no-mail', rule_hash: 'hash-no-mail', origin: 'nixie' }],
    changes: [
      {
        change_id: 'change-no-mail',
        rule_id: 'no-mail',
        rule_hash: 'hash-no-mail',
        state: 'in_force',
        changed_by: 'owner',
        reason: 'Approved in the conversation',
        changed_at: Date.UTC(2026, 11, 1),
      },
    ],
    versions: [
      { rule_hash: 'hash-no-mail', rule: JSON.stringify({ id: 'no-mail', outcome: 'deny' }) },
    ],
    folderRules: [],
    toolEffects: new Map(),
    historyRows: {
      rule_revisions: 0,
      snapshot_rules: 0,
      seeded_rules: 0,
      rule_fires: 0,
      closed_rule_proposals: 0,
      suggested_rule_answers: 0,
      suggested_rule_checks: 0,
      suggested_rule_groups: 0,
    },
  });
});

test('it takes the given tables in place of the ones it builds', () => {
  expect(
    buildMockV1RuleSource([], { folderRules: [{ rule_id: 'a', path: 'a.yaml' }] }).folderRules,
  ).toStrictEqual([{ rule_id: 'a', path: 'a.yaml' }]);
});
