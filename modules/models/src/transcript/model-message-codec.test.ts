import { expect, test } from 'bun:test';
import type { z } from 'zod';
import { messageFieldsSchema, modelMessageCodec } from './model-message-codec';

test('it decodes the payload a writer encodes', () => {
  const payload = modelMessageCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    request: 61,
    stop: 'calls',
    calls: 2,
    usage: {
      uncachedInputTokens: 120,
      cacheReadTokens: 4000,
      cacheWrite5mTokens: 300,
      cacheWrite1hTokens: 0,
      outputTokens: 85,
      reasoningTokens: 40,
    },
  });

  expect(modelMessageCodec.decode(payload)).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    request: 61,
    stop: 'calls',
    calls: 2,
    usage: {
      uncachedInputTokens: 120,
      cacheReadTokens: 4000,
      cacheWrite5mTokens: 300,
      cacheWrite1hTokens: 0,
      outputTokens: 85,
      reasoningTokens: 40,
    },
  });
});

test('it decodes a payload whose guest reported no usage', () => {
  const fields = {
    model: 'gpt-test-1',
    profile: 'chat-direct',
    request: 62,
    stop: 'end' as const,
    calls: 0,
  };

  expect(modelMessageCodec.decode(modelMessageCodec.encode(fields))).toStrictEqual(fields);
});

test('it decodes a stored payload that holds an estimate mark, and drops the mark', () => {
  const usage = {
    uncachedInputTokens: 480,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 0,
  };

  const decoded = modelMessageCodec.decode({
    model: 'gpt-test-1',
    profile: 'chat-direct',
    request: 62,
    stop: 'end',
    calls: 0,
    usage,
    isEstimated: true,
  });

  expect(decoded).toStrictEqual({
    model: 'gpt-test-1',
    profile: 'chat-direct',
    request: 62,
    stop: 'end',
    calls: 0,
    usage,
  });
});

test('it refuses a call name in the payload', () => {
  expect(() =>
    modelMessageCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      request: 61,
      stop: 'calls',
      calls: 1,
      usage: {
        uncachedInputTokens: 120,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 85,
      },
      name: 'beds.read',
    }),
  ).toThrow(/name/u);
});

test('it reads the message in the erasable fields', () => {
  const fields: z.output<typeof messageFieldsSchema> = {
    message: {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Reading bed 3.' },
        { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' }, signature: 's1' },
      ],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
    },
  };

  expect(messageFieldsSchema.parse(fields)).toStrictEqual(fields);
});
