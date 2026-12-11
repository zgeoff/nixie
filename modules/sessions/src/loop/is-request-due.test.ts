import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import {
  buildMockInputAddedRecord,
  buildMockMessageRecord,
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import { isRequestDue } from './is-request-due';
import type { StepState } from './types';

test.each<{
  title: string;
  state: StepState;
  records: LogRecord[];
  modelCallLimit: number | null;
  expected: boolean;
}>([
  {
    title: 'true for a turn with no limit that needs a request',
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
    ],
    modelCallLimit: null,
    expected: true,
  },
  {
    title: 'false for a turn at its request limit',
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({ sequence: 4, request: 3, outcome: 'failed', error: 'guest' }),
    ],
    modelCallLimit: 1,
    expected: false,
  },
  {
    title: 'false for a turn at its request limit whose first transcript overflowed',
    state: { kind: 'needs_request', openRequest: null },
    records: [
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
    modelCallLimit: 1,
    expected: false,
  },
  {
    title: 'true at the request limit when the first request after a compaction overflowed',
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
      buildMockRequestStartedRecord({ sequence: 5, purpose: 'compaction' }),
      buildMockMessageRecord({ sequence: 6, request: 5 }),
      buildMockTranscriptOpenedRecord({ sequence: 7, reason: 'compaction' }),
      buildMockInputAddedRecord({ sequence: 8 }),
      buildMockRequestStartedRecord({ sequence: 9 }),
      buildMockRequestEndedRecord({
        sequence: 10,
        request: 9,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    modelCallLimit: 3,
    expected: true,
  },
  {
    title: 'true at the request limit when the compaction for an overflow overflowed',
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
      buildMockRequestStartedRecord({ sequence: 5, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 6,
        request: 5,
        outcome: 'failed',
        error: 'overflow',
      }),
    ],
    modelCallLimit: 2,
    expected: true,
  },
  {
    title:
      "true at the request limit when the model API refused the compaction for an overflow as the caller's fault",
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
      buildMockRequestStartedRecord({ sequence: 5, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 6,
        request: 5,
        outcome: 'failed',
        error: 'invalid_request',
      }),
    ],
    modelCallLimit: 2,
    expected: true,
  },
  {
    title:
      'false at the request limit when the compaction for an overflow failed for a reason a retry can pass',
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockRequestEndedRecord({
        sequence: 4,
        request: 3,
        outcome: 'failed',
        error: 'overflow',
      }),
      buildMockRequestStartedRecord({ sequence: 5, purpose: 'compaction' }),
      buildMockRequestEndedRecord({
        sequence: 6,
        request: 5,
        outcome: 'failed',
        error: 'overloaded',
      }),
    ],
    modelCallLimit: 2,
    expected: false,
  },
  {
    title: 'false for a message that waits for its commit',
    state: { kind: 'needs_commit', message: 4 },
    records: [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockRequestStartedRecord({ sequence: 3 }),
      buildMockMessageRecord({ sequence: 4, request: 3 }),
    ],
    modelCallLimit: null,
    expected: false,
  },
])('it gives $title', (row) => {
  expect(
    isRequestDue(row.state, row.records, {
      turn: { modelCallLimit: row.modelCallLimit, isInterrupted: false },
      compaction: { isTurnStart: false, threshold: 0.8, contextWindow: 200_000 },
    }),
  ).toBe(row.expected);
});
