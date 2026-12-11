import { expect, test } from 'bun:test';
import { buildMockMessageRecord } from './build-mock-message-record';

test('it builds a readable answer that counts the calls of the content a test gives', () => {
  expect(
    buildMockMessageRecord({
      sequence: 5,
      content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
    }),
  ).toStrictEqual({
    sequence: 5,
    recordedAt: expect.any(Date),
    kind: 'model.message',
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
      request: 2,
      stop: 'calls',
      calls: 1,
      usage: {
        uncachedInputTokens: 120,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 40,
      },
    },
    erasable: {
      status: 'readable',
      fields: {
        message: {
          role: 'assistant',
          content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
      },
    },
  });
});

test('it stores the call count a test gives in place of the count of the content', () => {
  expect(
    buildMockMessageRecord({
      content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      calls: 0,
    }).payload,
  ).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    request: 2,
    stop: 'calls',
    calls: 0,
    usage: {
      uncachedInputTokens: 120,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 40,
    },
  });
});

test('it stores the stop a test gives in place of the stop of the content', () => {
  expect(buildMockMessageRecord({ stop: 'output_cap' }).payload).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    request: 2,
    stop: 'output_cap',
    calls: 0,
    usage: {
      uncachedInputTokens: 120,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 40,
    },
  });
});

test('it stores the usage a test gives', () => {
  const usage = {
    uncachedInputTokens: 170_000,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  expect(buildMockMessageRecord({ usage }).payload['usage']).toStrictEqual(usage);
});

test('it stores no usage when a test gives null', () => {
  expect(buildMockMessageRecord({ usage: null }).payload).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    request: 2,
    stop: 'end',
    calls: 0,
  });
});
