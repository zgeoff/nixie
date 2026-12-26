import { expect, test } from 'bun:test';
import { buildMockV1TaskRow } from './build-mock-v1-task-row';

test('it builds an ended delegated task with the given fields in place', () => {
  expect(buildMockV1TaskRow({ state: 'running' })).toStrictEqual({
    task_id: 'errand',
    is_conversation: 0,
    state: 'running',
    definition_id: null,
    definition_hash: null,
    created_sequence: 2,
    read_cursor: 0,
    started_by: 'conversation',
  });
});
