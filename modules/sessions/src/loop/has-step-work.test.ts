import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import {
  buildMockInputAddedRecord,
  buildMockMessageRecord,
  buildMockRequestStartedRecord,
  buildMockSessionInvalidatedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import { hasStepWork } from './has-step-work';

test.each<[string, LogRecord[], { hasNewWork: boolean; isTask: boolean }, boolean]>([
  ['new work on a thread with no records', [], { hasNewWork: true, isTask: false }, true],
  [
    'no new work on a conversation with no records',
    [],
    { hasNewWork: false, isTask: false },
    false,
  ],
  ['no new work on a task with no opening', [], { hasNewWork: false, isTask: true }, true],
  [
    'no new work on a task whose first opening has no input after it',
    [buildMockTranscriptOpenedRecord({ sequence: 1 })],
    { hasNewWork: false, isTask: true },
    true,
  ],
  [
    'no new work on a task whose turn ended after its opening',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockLogRecord({ sequence: 2, kind: 'model.turn_ended', thread: 'conversation' }),
    ],
    { hasNewWork: false, isTask: true },
    false,
  ],
  [
    'no new work and a turn whose round ran',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockMessageRecord({ sequence: 3, request: 2 }),
      buildMockInputAddedRecord({
        sequence: 4,
        payload: { source: 'tool', callKey: '3:0', result: 5 },
      }),
    ],
    { hasNewWork: false, isTask: true },
    true,
  ],
  [
    'no new work after the turn ended',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockRequestStartedRecord({ sequence: 2 }),
      buildMockMessageRecord({ sequence: 3, request: 2 }),
      buildMockLogRecord({ sequence: 4, kind: 'model.turn_ended', thread: 'conversation' }),
      buildMockSessionInvalidatedRecord({ sequence: 5 }),
    ],
    { hasNewWork: false, isTask: true },
    false,
  ],
  [
    'no new work after an interrupt cut a task turn',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockLogRecord({
        sequence: 2,
        kind: 'model.turn_ended',
        thread: 'conversation',
        payload: { outcome: 'interrupted', isInterrupted: true },
      }),
      buildMockLogRecord({ sequence: 3, kind: 'task.step_committed', thread: 'conversation' }),
    ],
    { hasNewWork: false, isTask: true },
    true,
  ],
  [
    'no new work after an interrupt ended a conversation turn',
    [
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockLogRecord({
        sequence: 2,
        kind: 'model.turn_ended',
        thread: 'conversation',
        payload: { outcome: 'interrupted' },
      }),
    ],
    { hasNewWork: false, isTask: false },
    false,
  ],
])('it tells whether a step has work for %s', (_title, records, facts, expected) => {
  expect(hasStepWork(records, facts)).toBe(expected);
});
