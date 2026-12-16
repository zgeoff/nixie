import { expect, test } from 'bun:test';
import { buildMockV1RuleSource } from './build-mock-v1-rule-source';

test('it holds each given rule in force through one change the owner made', () => {
  expect(
    buildMockV1RuleSource([{ id: 'clock', outcome: 'allow', tools: ['time.now'] }]),
  ).toStrictEqual({
    rules: [{ rule_id: 'clock', rule_hash: 'hash-clock', origin: 'nixie' }],
    changes: [
      {
        change_id: 'change-clock',
        rule_id: 'clock',
        rule_hash: 'hash-clock',
        state: 'in_force',
        changed_by: 'owner',
        reason: 'Approved for the task weekly-seed-check',
        changed_at: Date.UTC(2026, 11, 1),
      },
    ],
    versions: [
      { rule_hash: 'hash-clock', rule: '{"id":"clock","outcome":"allow","tools":["time.now"]}' },
    ],
    folderRules: [],
    historyRows: { rule_revisions: 0, snapshot_rules: 0, seeded_rules: 0, rule_fires: 0 },
  });
});
