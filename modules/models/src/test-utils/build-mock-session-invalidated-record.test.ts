import { expect, test } from 'bun:test';
import { buildMockSessionInvalidatedRecord } from './build-mock-session-invalidated-record';

test("it builds a forget's invalidation, with no scope", () => {
  expect(buildMockSessionInvalidatedRecord({ sequence: 9 })).toMatchObject({
    sequence: 9,
    kind: 'model.session_invalidated',
    thread: 'conversation',
    payload: {},
  });
});

test("it builds the invalidation of an ended task's keys with its scope", () => {
  expect(buildMockSessionInvalidatedRecord({ scope: 'task_end' })).toMatchObject({
    sequence: 2,
    kind: 'model.session_invalidated',
    payload: { scope: 'task_end' },
  });
});
