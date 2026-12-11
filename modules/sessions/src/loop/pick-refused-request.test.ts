import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import {
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
} from '@heynixie/models/test-utils';
import { pickRefusedRequest } from './pick-refused-request';

test.each<[string, LogRecord[], string, number | null]>([
  [
    'a thread with no refusal',
    [buildMockRequestStartedRecord({ sequence: 2 })],
    'a1'.repeat(32),
    null,
  ],
  [
    'a refusal of the same input',
    [
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'invalid_request',
      }),
    ],
    'a1'.repeat(32),
    2,
  ],
  [
    'a refusal of another input',
    [
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockRequestEndedRecord({
        sequence: 3,
        request: 2,
        outcome: 'failed',
        error: 'invalid_request',
      }),
    ],
    'b2'.repeat(32),
    null,
  ],
])('it picks the refused request for %s', (_title, records, inputHash, expected) => {
  expect(pickRefusedRequest(records, inputHash)).toBe(expected);
});
