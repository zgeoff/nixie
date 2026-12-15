import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import {
  buildMockInputAddedRecord,
  buildMockMessageRecord,
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import type { OverflowNeed } from './pick-overflow';
import { pickOverflow } from './pick-overflow';

test.each<[string, LogRecord[], OverflowNeed | null]>([
  ['a thread with no opening', [], null],
  [
    'a transcript whose turn request was answered',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockMessageRecord({ sequence: 3, request: 2 }),
    ],
    null,
  ],
  [
    'a turn request that failed another way',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockRequestEndedRecord({ sequence: 3, request: 2, outcome: 'failed', error: 'guest' }),
    ],
    null,
  ],
  [
    'an overflow on the first turn request of a first transcript',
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
    'rebuild',
  ],
  [
    'an overflow on a later turn request of a transcript that a compaction opened',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1, reason: 'compaction' }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockMessageRecord({ sequence: 3, request: 2 }),
      buildMockRequestStartedRecord({ sequence: 4 }),
      buildMockRequestEndedRecord({
        sequence: 5,
        request: 4,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    'rebuild',
  ],
  [
    'an overflow on the first turn request of a transcript that a compaction opened',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1, reason: 'compaction' }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    'rebuild',
  ],
  [
    'an overflow on the first turn request of a transcript that an overflow opened',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1, reason: 'overflow' }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    'wait',
  ],
  [
    'an overflow on the first request that reached the model after a rebuild, past a request a stop left unsent',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1, reason: 'overflow' }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockRequestEndedRecord({ sequence: 3, request: 2, outcome: 'interrupted' }),
      buildMockRequestStartedRecord({ sequence: 4 }),
      buildMockRequestEndedRecord({
        sequence: 5,
        request: 4,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    'wait',
  ],
  [
    'an overflowed compaction request with no turn request after it',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2, purpose: 'compaction' }),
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
    'an overflow that an opening after it left behind',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'overflow',
      }),
      buildMockTranscriptOpenedRecord({ sequence: 4, reason: 'overflow' }),
    ],
    null,
  ],
])('it picks the overflow need of %s', (_, records, expected) => {
  expect(pickOverflow(records)).toBe(expected);
});
