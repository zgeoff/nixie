import { expect, test } from 'bun:test';
import {
  buildMockMessageRecord,
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
} from '@heynixie/models/test-utils';
import { collectTurnSpend } from './collect-turn-spend';

test("it leaves an answered compaction's message out of the turn's sums, because its summary counts it", () => {
  expect(
    collectTurnSpend(
      [
        buildMockRequestStartedRecord({ sequence: 10, purpose: 'compaction' }),
        buildMockMessageRecord({
          sequence: 11,
          request: 10,
          usage: {
            uncachedInputTokens: 5000,
            cacheReadTokens: 0,
            cacheWrite5mTokens: 0,
            cacheWrite1hTokens: 0,
            outputTokens: 200,
          },
        }),
        buildMockRequestStartedRecord({ sequence: 13 }),
        buildMockMessageRecord({ sequence: 14, request: 13 }),
      ],
      null,
    ),
  ).toStrictEqual({ inputTokens: 120, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0 });
});

test("it counts a failed compaction request in the turn's sums through its end", () => {
  expect(
    collectTurnSpend(
      [
        buildMockRequestStartedRecord({ sequence: 10, purpose: 'compaction' }),
        buildMockRequestEndedRecord({
          sequence: 11,
          request: 10,
          outcome: 'failed',
          error: 'overloaded',
          usage: {
            uncachedInputTokens: 820,
            cacheReadTokens: 0,
            cacheWrite5mTokens: 0,
            cacheWrite1hTokens: 0,
            outputTokens: 0,
          },
        }),
        buildMockRequestStartedRecord({ sequence: 13 }),
        buildMockMessageRecord({ sequence: 14, request: 13 }),
      ],
      null,
    ),
  ).toStrictEqual({ inputTokens: 940, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0 });
});

test('it counts nothing for an answer or a request end whose guest reported no usage', () => {
  expect(
    collectTurnSpend(
      [
        buildMockRequestStartedRecord({ sequence: 10 }),
        buildMockRequestEndedRecord({ sequence: 11, request: 10 }),
        buildMockRequestStartedRecord({ sequence: 12 }),
        buildMockMessageRecord({ sequence: 13, request: 12, usage: null }),
        buildMockRequestStartedRecord({ sequence: 14 }),
        buildMockMessageRecord({ sequence: 15, request: 14 }),
      ],
      null,
    ),
  ).toStrictEqual({ inputTokens: 120, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0 });
});
