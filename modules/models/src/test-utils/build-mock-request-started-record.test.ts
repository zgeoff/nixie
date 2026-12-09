import { expect, test } from 'bun:test';
import { buildMockRequestStartedRecord } from './build-mock-request-started-record';

test('it builds a turn request under the step key a test gives', () => {
  expect(buildMockRequestStartedRecord({ sequence: 7, stepKey: 'conversation:4' })).toStrictEqual({
    sequence: 7,
    recordedAt: expect.any(Date),
    kind: 'model.request_started',
    thread: 'conversation',
    stepKey: 'conversation:4',
    parent: null,
    contentSource: null,
    decision: null,
    promptCause: null,
    approval: null,
    definitions: { snapshotHash: expect.any(String) },
    payload: {
      model: 'claude-test-1',
      profile: 'chat-direct',
      purpose: 'turn',
      stepKey: 'conversation:4',
      inputHash: 'a1'.repeat(32),
      inputBytes: 2048,
    },
    erasable: { status: 'none' },
  });
});

test('it builds a compaction request when a test asks for one', () => {
  expect(buildMockRequestStartedRecord({ purpose: 'compaction' }).payload).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    purpose: 'compaction',
    stepKey: 'conversation:1',
    inputHash: 'a1'.repeat(32),
    inputBytes: 2048,
  });
});
