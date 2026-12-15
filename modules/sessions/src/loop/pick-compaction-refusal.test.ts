import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import {
  buildMockInputAddedRecord,
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import type { CompactionRefusal } from './pick-compaction-refusal';
import { pickCompactionRefusal } from './pick-compaction-refusal';

test.each<[string, LogRecord[], CompactionRefusal | null]>([
  [
    'a compaction the model API refused as too big, with no turn request after it',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
      buildMockInputAddedRecord({ sequence: 5 }),
    ],
    { error: 'overflow', request: 3 },
  ],
  [
    "a compaction the model API refused as the caller's fault",
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'invalid_request',
      }),
    ],
    { error: 'invalid_request', request: 2 },
  ],
  [
    'a compaction whose answer held no summary, with no turn request after it',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'unknown',
        usage: {
          uncachedInputTokens: 5000,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 20,
        },
      }),
    ],
    { error: 'no_summary', request: 2 },
  ],
  [
    'a compaction that failed with an unknown error and reported no usage',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'unknown',
      }),
    ],
    null,
  ],
  [
    'a refused compaction that a turn request came after',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'invalid_request',
      }),
      buildMockRequestStartedRecord({ sequence: 4, purpose: 'turn' }),
    ],
    null,
  ],
  [
    'a compaction that failed for a reason a retry can pass',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'overloaded',
      }),
    ],
    null,
  ],
  [
    'a turn request the model API refused',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2, purpose: 'turn' }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    null,
  ],
  [
    'a refused compaction before the newest opening',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'overflow',
      }),
      buildMockTranscriptOpenedRecord({ sequence: 4 }),
    ],
    null,
  ],
])('it picks the compaction refusal for %s', (_title, records, expected) => {
  expect(pickCompactionRefusal(records)).toStrictEqual(expected);
});
