import { expect, test } from 'bun:test';
import { buildMockV1TaskSource } from './build-mock-v1-task-source';

test('it builds an empty source with the given tables in place', () => {
  expect(
    buildMockV1TaskSource({ waits: [{ task_id: 'task-1', wait_state: 'woken' }] }),
  ).toStrictEqual({
    connections: [],
    tasks: [],
    startedTasks: [],
    runs: [],
    messages: [],
    waits: [{ task_id: 'task-1', wait_state: 'woken' }],
    timers: [],
    versions: [],
    triggers: [],
    changes: [],
    codingTasks: [],
    keyDefinitionIDs: [],
    headAtMs: 0,
    folderTasks: null,
  });
});
