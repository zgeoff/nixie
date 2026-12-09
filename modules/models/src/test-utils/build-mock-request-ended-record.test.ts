import { expect, test } from 'bun:test';
import { buildMockRequestEndedRecord } from './build-mock-request-ended-record';

test('it builds an interrupted request with an estimated usage', () => {
  expect(buildMockRequestEndedRecord({ sequence: 8, request: 7 })).toStrictEqual({
    sequence: 8,
    recordedAt: expect.any(Date),
    kind: 'model.request_ended',
    thread: 'conversation',
    stepKey: null,
    parent: null,
    contentSource: null,
    decision: null,
    promptCause: null,
    approval: null,
    definitions: { snapshotHash: expect.any(String) },
    payload: {
      model: 'claude-test-1',
      profile: 'chat-direct',
      request: 7,
      outcome: 'interrupted',
      usage: {
        uncachedInputTokens: 820,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
      isEstimated: true,
    },
    erasable: { status: 'readable', fields: {} },
  });
});

test('it builds a failed request with the error a test gives', () => {
  expect(buildMockRequestEndedRecord({ outcome: 'failed', error: 'guest' }).payload).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    request: 2,
    outcome: 'failed',
    error: 'guest',
    usage: {
      uncachedInputTokens: 820,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    isEstimated: true,
  });
});
