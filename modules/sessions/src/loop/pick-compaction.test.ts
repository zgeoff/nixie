import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import {
  buildMockInputAddedRecord,
  buildMockMessageRecord,
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import type { CompactionFacts, CompactionNeed } from './pick-compaction';
import { pickCompaction } from './pick-compaction';

test.each<[string, LogRecord[], Partial<CompactionFacts>, CompactionNeed | null]>([
  [
    'a transcript below the threshold',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockMessageRecord({
        sequence: 4,
        request: 3,
        usage: {
          uncachedInputTokens: 159_899,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 100,
        },
      }),
    ],
    {},
    null,
  ],
  [
    'a transcript at the threshold',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockMessageRecord({
        sequence: 4,
        request: 3,
        usage: {
          uncachedInputTokens: 159_900,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 100,
        },
      }),
    ],
    {},
    { kind: 'compact', contextSize: 160_000 },
  ],
  [
    'a transcript past the threshold',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockMessageRecord({
        sequence: 4,
        request: 3,
        usage: {
          uncachedInputTokens: 189_900,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 100,
        },
      }),
    ],
    {},
    { kind: 'compact', contextSize: 190_000 },
  ],
  [
    'a transcript whose newest answer reported no usage, past the threshold by the answer before',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockMessageRecord({
        sequence: 4,
        request: 3,
        usage: {
          uncachedInputTokens: 169_900,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 100,
        },
      }),
      buildMockInputAddedRecord({ sequence: 5 }),
      buildMockRequestStartedRecord({ sequence: 6 }),
      buildMockMessageRecord({ sequence: 7, request: 6, usage: null }),
    ],
    {},
    { kind: 'compact', contextSize: 170_000 },
  ],
  [
    'a transcript with no answer since its opening',
    [buildMockTranscriptOpenedRecord({ sequence: 1 }), buildMockInputAddedRecord({ sequence: 2 })],
    {},
    null,
  ],
  [
    'a turn that is not starting',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockMessageRecord({
        sequence: 4,
        request: 3,
        usage: {
          uncachedInputTokens: 189_900,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 100,
        },
      }),
    ],
    { isTurnStart: false },
    null,
  ],
  ['a thread with no opening', [], {}, null],
  [
    'a turn request that overflowed mid-turn, which a rebuild answers',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockMessageRecord({
        sequence: 4,
        request: 3,
        usage: {
          uncachedInputTokens: 119_900,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 100,
        },
      }),
      buildMockRequestStartedRecord({ sequence: 5 }),
      buildMockRequestEndedRecord({
        sequence: 6,
        request: 5,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    { isTurnStart: false },
    null,
  ],
  [
    'an overflow on the first turn request of a transcript, which a rebuild answers',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    { isTurnStart: false },
    null,
  ],
  [
    'the first turn request on a transcript that a compaction opened, overflowed',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1, reason: 'compaction' }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    { isTurnStart: false },
    { kind: 'overflow_after_compaction' },
  ],
  [
    'a later turn request on a transcript that a compaction opened, overflowed, which a rebuild answers',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1, reason: 'compaction' }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockMessageRecord({
        sequence: 4,
        request: 3,
        usage: {
          uncachedInputTokens: 39_900,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 100,
        },
      }),
      buildMockRequestStartedRecord({ sequence: 5 }),
      buildMockRequestEndedRecord({
        sequence: 6,
        request: 5,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    { isTurnStart: false },
    null,
  ],
  [
    'the first turn request on a transcript that an overflow rebuilt, overflowed',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1, reason: 'overflow' }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    { isTurnStart: false },
    { kind: 'overflow_after_compaction' },
  ],
  [
    'an overflow before the newest opening',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
      buildMockTranscriptOpenedRecord({ sequence: 5, reason: 'compaction' }),
    ],
    { isTurnStart: false },
    null,
  ],
  [
    'a turn request that failed another way',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({ sequence: 4, request: 3, outcome: 'failed', error: 'guest' }),
    ],
    { isTurnStart: false },
    null,
  ],
])('it picks the compaction for %s', (_, records, facts, expected) => {
  expect(
    pickCompaction(records, {
      isTurnStart: true,
      threshold: 0.8,
      contextWindow: 200_000,
      ...facts,
    }),
  ).toStrictEqual(expected);
});
