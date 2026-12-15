import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import {
  buildMockInputAddedRecord,
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
  buildMockSessionInvalidatedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import type { OpeningFacts, OpeningReason } from './pick-opening-reason';
import { pickOpeningReason } from './pick-opening-reason';

test.each<[string, LogRecord[], Partial<OpeningFacts>, OpeningReason | null]>([
  ['a thread with no opening', [], {}, { reason: 'first', isNotice: false }],
  ['an opening that still stands', [buildMockTranscriptOpenedRecord({ sequence: 1 })], {}, null],
  [
    'an opening that lost its key with no invalidation',
    [{ ...buildMockTranscriptOpenedRecord({ sequence: 1 }), erasable: { status: 'shredded' } }],
    {},
    { reason: 'forget', isNotice: true },
  ],
  [
    'a record after the opening that lost its key with no invalidation',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      { ...buildMockInputAddedRecord({ sequence: 2 }), erasable: { status: 'shredded' } },
    ],
    {},
    { reason: 'forget', isNotice: true },
  ],
  [
    'an interrupted request end that holds no erasable field',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      { ...buildMockRequestEndedRecord({ sequence: 3, request: 2 }), erasable: { status: 'none' } },
    ],
    {},
    null,
  ],
  [
    "a forget's invalidation after the opening",
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockSessionInvalidatedRecord({ sequence: 2 }),
    ],
    {},
    { reason: 'forget', isNotice: true },
  ],
  [
    'an invalidation of every transcript after the opening',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockSessionInvalidatedRecord({ sequence: 2, scope: 'transcript' }),
    ],
    {},
    { reason: 'forget', isNotice: true },
  ],
  [
    "the removal of an ended task's keys after the opening",
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockSessionInvalidatedRecord({ sequence: 2, scope: 'task_end' }),
    ],
    {},
    { reason: 'forget', isNotice: false },
  ],
  [
    'an invalidation before the opening',
    [
      buildMockSessionInvalidatedRecord({ sequence: 1 }),
      buildMockTranscriptOpenedRecord({ sequence: 2 }),
    ],
    {},
    null,
  ],
  [
    'a changed prompt at the start of a turn',
    [buildMockTranscriptOpenedRecord({ sequence: 1 })],
    { systemHash: 'ef'.repeat(32) },
    { reason: 'definitions', isNotice: false },
  ],
  [
    'a changed tool list at the start of a turn',
    [buildMockTranscriptOpenedRecord({ sequence: 1 })],
    { toolsHash: 'ef'.repeat(32) },
    { reason: 'definitions', isNotice: false },
  ],
  [
    'a changed prompt inside a turn',
    [buildMockTranscriptOpenedRecord({ sequence: 1 })],
    { systemHash: 'ef'.repeat(32), isTurnStart: false },
    null,
  ],
  [
    'a changed model at the start of a turn',
    [buildMockTranscriptOpenedRecord({ sequence: 1 })],
    { model: 'claude-test-2' },
    { reason: 'profile', isNotice: false },
  ],
  [
    'an opening older than the expiry age inside a turn',
    [
      buildMockTranscriptOpenedRecord({
        sequence: 1,
        recordedAt: new Date('2026-01-01T00:00:00Z'),
      }),
    ],
    { nowMs: Date.parse('2026-02-01T00:00:00Z'), isTurnStart: false },
    { reason: 'age', isNotice: false },
  ],
  [
    'a turn request that overflowed on an opening older than the expiry age',
    [
      buildMockTranscriptOpenedRecord({
        sequence: 1,
        recordedAt: new Date('2026-01-01T00:00:00Z'),
      }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    { nowMs: Date.parse('2026-02-01T00:00:00Z'), isTurnStart: false },
    { reason: 'overflow', isNotice: true },
  ],
  [
    'an overflow on the first turn request of a transcript that a compaction opened',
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
    { reason: 'overflow', isNotice: true },
  ],
  [
    'a turn request that overflowed inside a turn',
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
    { reason: 'overflow', isNotice: true },
  ],
  [
    'an overflow on the first turn request of a transcript that an overflow opened',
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
    null,
  ],
  [
    'an overflow that an opening after it answered',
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
    { isTurnStart: false },
    null,
  ],
  [
    'a changed model after the first request of a transcript that an overflow opened overflowed',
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
    { isTurnStart: false, model: 'a-larger-model' },
    { reason: 'profile', isNotice: false },
  ],
  [
    'a changed prompt after the first request of a transcript that an overflow opened overflowed',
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
    { isTurnStart: false, systemHash: 'ef'.repeat(32) },
    null,
  ],
  [
    'an opening younger than the expiry age',
    [
      buildMockTranscriptOpenedRecord({
        sequence: 1,
        recordedAt: new Date('2026-01-01T00:00:00Z'),
      }),
    ],
    { nowMs: Date.parse('2026-01-30T00:00:00Z') },
    null,
  ],
])('it gives the opening reason for %s', (_title, records, facts, expected) => {
  const reason = pickOpeningReason(records, {
    isTurnStart: true,
    systemHash: 'ab'.repeat(32),
    toolsHash: 'cd'.repeat(32),
    model: 'claude-test-1',
    profile: 'chat-direct',
    nowMs: Date.now(),
    expireAfterMs: 30 * 86_400_000,
    ...facts,
  });

  expect(reason).toStrictEqual(expected);
});
