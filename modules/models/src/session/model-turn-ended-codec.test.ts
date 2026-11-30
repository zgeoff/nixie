import { expect, test } from 'bun:test';
import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { modelTurnEndedCodec } from './model-turn-ended-codec';

test('it decodes the payload a writer encodes', () => {
  const payload = modelTurnEndedCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    stopReason: 'end_turn',
    terminalReason: 'completed',
    turns: 2,
    inputTokens: 1200,
    outputTokens: 80,
    cacheReadTokens: 900,
    cacheWriteTokens: 300,
    contextSize: 2400,
    contextWindow: 200_000,
    pinnedCore: [{ itemID: 'item-1', version: 1 }],
    retrieved: [{ itemID: 'item-2', version: 3 }],
    invalidatedThrough: 0,
    sessionImageBytes: 0,
    sessionImageCount: 0,
    recalledThrough: 41,
    memoryNotedThrough: 40,
  });

  expect(modelTurnEndedCodec.decode(payload)).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    stopReason: 'end_turn',
    terminalReason: 'completed',
    turns: 2,
    inputTokens: 1200,
    outputTokens: 80,
    cacheReadTokens: 900,
    cacheWriteTokens: 300,
    contextSize: 2400,
    contextWindow: 200_000,
    pinnedCore: [{ itemID: 'item-1', version: 1 }],
    retrieved: [{ itemID: 'item-2', version: 3 }],
    invalidatedThrough: 0,
    sessionImageBytes: 0,
    sessionImageCount: 0,
    recalledThrough: 41,
    memoryNotedThrough: 40,
  });
});

test('it decodes the wait notices that a turn end told', () => {
  const payload = modelTurnEndedCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    stopReason: 'end_turn',
    turns: 1,
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    pinnedCore: [],
    retrieved: [],
    invalidatedThrough: 0,
    sessionImageBytes: 0,
    sessionImageCount: 0,
    waitNoticesTold: [70, 72],
  });

  expect(modelTurnEndedCodec.decode(payload)).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    stopReason: 'end_turn',
    turns: 1,
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    pinnedCore: [],
    retrieved: [],
    invalidatedThrough: 0,
    sessionImageBytes: 0,
    sessionImageCount: 0,
    waitNoticesTold: [70, 72],
  });
});

test('it decodes a turn end written before turns told wait notices, with none told', () => {
  const decoded = modelTurnEndedCodec.decode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    stopReason: 'end_turn',
    turns: 1,
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    pinnedCore: [],
    retrieved: [],
    invalidatedThrough: 0,
    sessionImageBytes: 0,
    sessionImageCount: 0,
  });

  expect(decoded).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    stopReason: 'end_turn',
    turns: 1,
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    pinnedCore: [],
    retrieved: [],
    invalidatedThrough: 0,
    sessionImageBytes: 0,
    sessionImageCount: 0,
  });
});

test('it decodes a turn end that carries the turn thinking tokens', () => {
  const payload = modelTurnEndedCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    stopReason: 'end_turn',
    turns: 1,
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    thinkingTokens: 236,
    pinnedCore: [],
    retrieved: [],
    invalidatedThrough: 0,
    sessionImageBytes: 0,
    sessionImageCount: 0,
  });

  expect(modelTurnEndedCodec.decode(payload).thinkingTokens).toBe(236);
});

test('it reads the context of a turn from before turns kept their memory', () => {
  expect(
    modelTurnEndedCodec.tryDecodePartial({
      model: 'claude-test-1',
      profile: 'chat-direct',
      stopReason: 'end_turn',
      contextSize: 2400,
      contextWindow: 200_000,
    }),
  ).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    stopReason: 'end_turn',
    contextSize: 2400,
    contextWindow: 200_000,
  });
});

test('it refuses a pinned item version below the first', () => {
  expect(() =>
    modelTurnEndedCodec.decode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      stopReason: 'end_turn',
      turns: 2,
      inputTokens: 1200,
      outputTokens: 80,
      cacheReadTokens: 900,
      cacheWriteTokens: 300,
      pinnedCore: [{ itemID: 'item-1', version: 0 }],
      retrieved: [],
      invalidatedThrough: 0,
      sessionImageBytes: 0,
      sessionImageCount: 0,
    }),
  ).toThrow(/"path": \[\s+"pinnedCore",\s+0,\s+"version"\s+\]/u);
});

test('it decodes a payload with outcome under a copy of the codec without the key', () => {
  const payload = modelTurnEndedCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    outcome: 'finished',
    stopReason: 'end_turn',
    turns: 1,
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    pinnedCore: [],
    retrieved: [],
    invalidatedThrough: 0,
    sessionImageBytes: 0,
    sessionImageCount: 0,
  });

  const lastRelease = defineRecordCodec(
    'model.turn_ended',
    z.object({ model: z.string(), profile: z.string(), stopReason: z.string().nullable() }),
  );

  expect(lastRelease.decode(payload)).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    stopReason: 'end_turn',
  });
});
