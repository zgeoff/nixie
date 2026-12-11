import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import {
  buildMockMessageRecord,
  buildMockRequestStartedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import { pickUnsentOpening } from './pick-unsent-opening';

test.each<[string, LogRecord[], number | null]>([
  ['a thread with no opening', [], null],
  [
    'an opening a request followed',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2 }),
    ],
    null,
  ],
  [
    "a compaction's opening that a kill left with no request after it, though the turn spent its last request on the compaction",
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2, purpose: 'turn' }),
      buildMockRequestStartedRecord({ sequence: 3, purpose: 'compaction' }),
      buildMockMessageRecord({ sequence: 4, request: 3 }),
      buildMockTranscriptOpenedRecord({ sequence: 5 }),
    ],
    5,
  ],
])('it picks the unsent opening of %s', (_title, records, expected) => {
  expect(pickUnsentOpening(records)).toBe(expected);
});
