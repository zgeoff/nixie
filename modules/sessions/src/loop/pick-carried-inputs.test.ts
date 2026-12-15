import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import {
  buildMockInputAddedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import { pickCarriedInputs } from './pick-carried-inputs';

test.each<[string, LogRecord[], number[]]>([
  [
    'an inbox input whose records an earlier step acknowledged',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: {
          source: 'inbox',
          read: [10],
          marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 0 },
        },
      }),
    ],
    [2],
  ],
  [
    'an inbox input whose record the step still holds',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: {
          source: 'inbox',
          read: [10],
          marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 0 },
        },
      }),
    ],
    [2],
  ],
  [
    'an inbox input that names a record the step still holds beside records it acknowledged',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: {
          source: 'inbox',
          read: [10, 11, 13],
          marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 0 },
        },
      }),
    ],
    [2],
  ],
  [
    'an inbox input that read nothing',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: {
          source: 'inbox',
          read: [],
          marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 0 },
        },
      }),
    ],
    [],
  ],
  [
    'a notice input',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({ sequence: 2, payload: { source: 'notice' } }),
    ],
    [],
  ],
  [
    'an input before the opening',
    [
      buildMockInputAddedRecord({
        sequence: 1,
        payload: {
          source: 'inbox',
          read: [10],
          marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 0 },
        },
      }),
      buildMockTranscriptOpenedRecord({ sequence: 2 }),
    ],
    [],
  ],
])('#pickCarriedInputs gives the right inputs for %s', (_title, records, expected) => {
  expect(pickCarriedInputs(records).map((record) => record.sequence)).toStrictEqual(expected);
});
