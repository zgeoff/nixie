import { expect, test } from 'bun:test';
import {
  buildMockMessageRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import { pickRequestEstimate } from './pick-request-estimate';

test('it estimates a cut request as the input tokens of the last answered request', () => {
  const transcript = [
    buildMockTranscriptOpenedRecord({ sequence: 1 }),
    buildMockMessageRecord({ sequence: 3, request: 2 }),
  ];

  expect(pickRequestEstimate(transcript, 5000)).toStrictEqual({
    uncachedInputTokens: 120,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 0,
  });
});

test('it estimates a cut request as 2 tokens for each 5 bytes of its input when no request was answered', () => {
  const transcript = [buildMockTranscriptOpenedRecord({ sequence: 1 })];

  expect(pickRequestEstimate(transcript, 5000)).toStrictEqual({
    uncachedInputTokens: 2000,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 0,
  });
});
