import type { V1TaskSource } from '../types';

// A v1 task source with every table empty, with the given tables in place of the empty ones.
export function buildMockV1TaskSource(tables: Partial<V1TaskSource> = {}): V1TaskSource {
  return {
    tasks: [],
    runs: [],
    messages: [],
    waits: [],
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
    ...tables,
  };
}
