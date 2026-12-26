import type { V1TaskSource } from '../types';

// A v1 task source with every table empty, with the given tables in place of the empty ones.
export function buildMockV1TaskSource(tables: Partial<V1TaskSource> = {}): V1TaskSource {
  return {
    connections: [],
    tasks: [],
    startedTasks: [],
    runs: [],
    messages: [],
    waits: [],
    timers: [],
    versions: [],
    triggers: [],
    changes: [],
    codingTasks: [],
    keyDefinitionIDs: [],
    headAtMs: 0,
    folderTasks: null,
    ...tables,
  };
}
