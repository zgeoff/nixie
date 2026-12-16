import { expect, test } from 'bun:test';
import { buildMockV1TaskSource } from './build-mock-v1-task-source';

test('it builds an empty source with the given tables in place', () => {
  expect(
    buildMockV1TaskSource({ waits: [{ task_id: 'task-1', wait_state: 'woken' }] }),
  ).toStrictEqual({
    tasks: [],
    runs: [],
    messages: [],
    waits: [{ task_id: 'task-1', wait_state: 'woken' }],
    timers: [],
    versions: [],
    triggers: [],
    changes: [],
    rules: {
      rules: [],
      changes: [],
      versions: [],
      folderRules: [],
      historyRows: { rule_revisions: 0, snapshot_rules: 0, seeded_rules: 0, rule_fires: 0 },
    },
    firedDefinitionIDs: new Set(),
  });
});
