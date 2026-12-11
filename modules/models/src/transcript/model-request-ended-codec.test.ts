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
  });
});

test('it decodes the payload of a request whose guest reported no usage', () => {
  const fields = {
    model: 'claude-test-1',
    profile: 'chat-direct',
    request: 61,
    outcome: 'interrupted' as const,
  };

  expect(modelRequestEndedCodec.decode(modelRequestEndedCodec.encode(fields))).toStrictEqual(
    fields,
  );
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

test.each([
  { outcome: 'failed', fields: {} },
  { outcome: 'aborted', fields: { error: 'auth' } },
  { outcome: 'interrupted', fields: { error: 'overflow' } },
])('it refuses an error that does not fit the $outcome outcome', (row) => {
  expect(() =>
    modelRequestEndedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      request: 61,
      outcome: row.outcome,
      usage: {
        uncachedInputTokens: 0,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
      ...row.fields,
    }),
  ).toThrow(/error/u);
});

test('it reads the detail in the erasable fields', () => {
  expect(requestEndedFieldsSchema.parse({ detail: 'the guest exited with code 1' })).toStrictEqual({
    detail: 'the guest exited with code 1',
  });
});
