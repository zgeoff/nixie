import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import {
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
} from '@heynixie/models/test-utils';
import { pickRefusedDetail } from './pick-refused-detail';

test.each<[string, LogRecord[], string, string | null]>([
  [
    'a thread with no refusal',
    [buildMockRequestStartedRecord({ sequence: 2 })],
    'a1'.repeat(32),
    null,
  ],
  [
    'a refusal of the same input, with the reason the model API gave',
    [
      buildMockRequestStartedRecord({ sequence: 2 }),
      {
        ...buildMockRequestEndedRecord({
          sequence: 3,
          request: 2,
          outcome: 'failed',
          error: 'invalid_request',
        }),
        erasable: {
          status: 'readable',
          fields: { detail: 'messages.1: the tool result is empty' },
        },
      },
    ],
    'a1'.repeat(32),
    'messages.1: the tool result is empty',
  ],
  [
    'a refusal of the same input whose reason a forget took',
    [
      buildMockRequestStartedRecord({ sequence: 2 }),
      {
        ...buildMockRequestEndedRecord({
          sequence: 3,
          request: 2,
          outcome: 'failed',
          error: 'invalid_request',
        }),
        erasable: { status: 'shredded' },
      },
    ],
    'a1'.repeat(32),
    'The model API refused this input, so nixie will not send it again.',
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
])('it picks the refusal detail for %s', (_title, records, inputHash, expected) => {
  expect(pickRefusedDetail(records, inputHash)).toBe(expected);
});
