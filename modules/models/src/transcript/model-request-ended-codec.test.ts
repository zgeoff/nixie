import { expect, test } from 'bun:test';
import { modelRequestEndedCodec, requestEndedFieldsSchema } from './model-request-ended-codec';

test('it decodes the payload a writer encodes', () => {
  const payload = modelRequestEndedCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    request: 61,
    outcome: 'failed',
    error: 'overflow',
    usage: {
      uncachedInputTokens: 900,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    isEstimated: true,
  });

  expect(modelRequestEndedCodec.decode(payload)).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    request: 61,
    outcome: 'failed',
    error: 'overflow',
    usage: {
      uncachedInputTokens: 900,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    isEstimated: true,
  });
});

test('it refuses the detail of a failure in the payload', () => {
  expect(() =>
    modelRequestEndedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      request: 61,
      outcome: 'failed',
      error: 'guest',
      usage: {
        uncachedInputTokens: 0,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
      detail: 'the guest exited with code 1',
    }),
  ).toThrow(/detail/u);
});

test('it refuses an error kind outside the list', () => {
  expect(() =>
    modelRequestEndedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      request: 61,
      outcome: 'failed',
      error: 'the guest exited with code 1',
      usage: {
        uncachedInputTokens: 0,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
    }),
  ).toThrow(/error/u);
});

test('it reads the detail in the erasable fields', () => {
  expect(requestEndedFieldsSchema.parse({ detail: 'the guest exited with code 1' })).toStrictEqual({
    detail: 'the guest exited with code 1',
  });
});
