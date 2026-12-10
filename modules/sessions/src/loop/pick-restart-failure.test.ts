import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import {
  buildMockMessageRecord,
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
} from '@heynixie/models/test-utils';
import { taskStepErroredCodec, taskStepInterruptedCodec } from '@heynixie/tasks/task';
import type { RestartFailure } from './pick-restart-failure';
import { pickRestartFailure } from './pick-restart-failure';

test.each<[string, LogRecord[], RestartFailure | null]>([
  ['no failure for a step never interrupted', [], null],
  [
    'no failure for the first interruption of a step',
    [
      buildMockLogRecord({
        sequence: 10,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:4' }),
      }),
    ],
    null,
  ],
  [
    'an interrupted failure for the second interruption of a step',
    [
      buildMockLogRecord({
        sequence: 10,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:4' }),
      }),
      buildMockLogRecord({
        sequence: 12,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:4' }),
      }),
    ],
    { reason: 'interrupted' },
  ],
  [
    'no failure for 3 interruptions of a step that each ended held',
    [10, 12, 14].map((sequence) =>
      buildMockLogRecord({
        sequence,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({
          taskID: 'task-tides',
          stepKey: 'task-tides:4',
          isHeld: true,
        }),
      }),
    ),
    null,
  ],
  [
    'no failure when a step error came after the second interruption',
    [
      buildMockLogRecord({
        sequence: 10,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:4' }),
      }),
      buildMockLogRecord({
        sequence: 12,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:4' }),
      }),
      buildMockLogRecord({
        sequence: 13,
        kind: 'task.step_errored',
        thread: 'task-tides',
        payload: taskStepErroredCodec.encode({
          taskID: 'task-tides',
          stepKey: 'task-tides:4',
          nextState: 'ready',
          errors: 1,
          reason: 'interrupted',
          claimableAt: 0,
        }),
      }),
    ],
    null,
  ],
  [
    'an interrupted failure for an interruption after that step error',
    [
      buildMockLogRecord({
        sequence: 10,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:4' }),
      }),
      buildMockLogRecord({
        sequence: 12,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:4' }),
      }),
      buildMockLogRecord({
        sequence: 13,
        kind: 'task.step_errored',
        thread: 'task-tides',
        payload: taskStepErroredCodec.encode({
          taskID: 'task-tides',
          stepKey: 'task-tides:4',
          nextState: 'ready',
          errors: 1,
          reason: 'interrupted',
          claimableAt: 0,
        }),
      }),
      buildMockLogRecord({
        sequence: 15,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:4' }),
      }),
    ],
    { reason: 'interrupted' },
  ],
  [
    'no failure when one of 2 interruptions names another step key',
    [
      buildMockLogRecord({
        sequence: 10,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:3' }),
      }),
      buildMockLogRecord({
        sequence: 12,
        kind: 'task.step_interrupted',
        thread: 'task-tides',
        payload: taskStepInterruptedCodec.encode({ taskID: 'task-tides', stepKey: 'task-tides:4' }),
      }),
    ],
    null,
  ],
  [
    'no failure for 3 unanswered requests on a task that is not the conversation',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({ sequence: 11, request: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockRequestEndedRecord({ sequence: 13, request: 12 }),
      buildMockRequestStartedRecord({ sequence: 14 }),
      buildMockRequestEndedRecord({ sequence: 15, request: 14 }),
    ],
    null,
  ],
])('it gives %s', (_title, records, expected) => {
  expect(
    pickRestartFailure(records, 'task-tides:4', { isConversation: false, unansweredLimit: 3 }),
  ).toStrictEqual(expected);
});

test.each<[string, LogRecord[], RestartFailure | null]>([
  [
    'requests_unanswered for 3 interrupted requests in a row',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({ sequence: 11, request: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockRequestEndedRecord({ sequence: 13, request: 12 }),
      buildMockRequestStartedRecord({ sequence: 14 }),
      buildMockRequestEndedRecord({ sequence: 15, request: 14 }),
    ],
    { reason: 'requests_unanswered' },
  ],
  [
    'requests_unanswered for 2 deaths of the guest and an interruption',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({ sequence: 11, request: 10, outcome: 'failed', error: 'guest' }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockRequestEndedRecord({ sequence: 13, request: 12, outcome: 'failed', error: 'guest' }),
      buildMockRequestStartedRecord({ sequence: 14 }),
      buildMockRequestEndedRecord({ sequence: 15, request: 14 }),
    ],
    { reason: 'requests_unanswered' },
  ],
  [
    'requests_unanswered when the newest of the 3 has no end yet',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({ sequence: 11, request: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockRequestEndedRecord({ sequence: 13, request: 12 }),
      buildMockRequestStartedRecord({ sequence: 14 }),
    ],
    { reason: 'requests_unanswered' },
  ],
  [
    'requests_unanswered over an interruption on the third unanswered request',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockLogRecord({
        sequence: 11,
        kind: 'task.step_interrupted',
        thread: 'conversation',
        payload: taskStepInterruptedCodec.encode({
          taskID: 'conversation',
          stepKey: 'conversation:5',
        }),
      }),
      buildMockRequestEndedRecord({ sequence: 12, request: 10 }),
      buildMockRequestStartedRecord({ sequence: 13 }),
      buildMockLogRecord({
        sequence: 14,
        kind: 'task.step_interrupted',
        thread: 'conversation',
        payload: taskStepInterruptedCodec.encode({
          taskID: 'conversation',
          stepKey: 'conversation:5',
        }),
      }),
      buildMockRequestEndedRecord({ sequence: 15, request: 13 }),
      buildMockLogRecord({
        sequence: 16,
        kind: 'task.step_errored',
        thread: 'conversation',
        payload: taskStepErroredCodec.encode({
          taskID: 'conversation',
          stepKey: 'conversation:5',
          nextState: 'ready',
          errors: 1,
          reason: 'interrupted',
          claimableAt: 0,
        }),
      }),
      buildMockRequestStartedRecord({ sequence: 17 }),
      buildMockLogRecord({
        sequence: 18,
        kind: 'task.step_interrupted',
        thread: 'conversation',
        payload: taskStepInterruptedCodec.encode({
          taskID: 'conversation',
          stepKey: 'conversation:5',
        }),
      }),
    ],
    { reason: 'requests_unanswered' },
  ],
  [
    'no failure for 2 unanswered requests',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({ sequence: 11, request: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockRequestEndedRecord({ sequence: 13, request: 12 }),
    ],
    null,
  ],
  [
    'no failure when an answered request sits among the last 3',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({ sequence: 11, request: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockMessageRecord({ sequence: 13, request: 12 }),
      buildMockRequestStartedRecord({ sequence: 14 }),
      buildMockRequestEndedRecord({ sequence: 15, request: 14 }),
      buildMockRequestStartedRecord({ sequence: 16 }),
      buildMockRequestEndedRecord({ sequence: 17, request: 16 }),
    ],
    null,
  ],
  [
    'no failure when one of the 3 failed with an error of the model API',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({
        sequence: 11,
        request: 10,
        outcome: 'failed',
        error: 'server_error',
      }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockRequestEndedRecord({ sequence: 13, request: 12 }),
      buildMockRequestStartedRecord({ sequence: 14 }),
      buildMockRequestEndedRecord({ sequence: 15, request: 14 }),
    ],
    null,
  ],
  [
    'no failure for requests before the step error that this rule threw',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({ sequence: 11, request: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockRequestEndedRecord({ sequence: 13, request: 12 }),
      buildMockRequestStartedRecord({ sequence: 14 }),
      buildMockRequestEndedRecord({ sequence: 15, request: 14 }),
      buildMockLogRecord({
        sequence: 16,
        kind: 'task.step_errored',
        thread: 'conversation',
        payload: taskStepErroredCodec.encode({
          taskID: 'conversation',
          stepKey: 'conversation:4',
          nextState: 'waiting',
          errors: 1,
          reason: 'requests_unanswered',
          claimableAt: 0,
        }),
      }),
      buildMockRequestStartedRecord({ sequence: 18 }),
      buildMockRequestEndedRecord({ sequence: 19, request: 18 }),
    ],
    null,
  ],
])('it gives the conversation %s', (_title, records, expected) => {
  expect(
    pickRestartFailure(records, 'conversation:5', { isConversation: true, unansweredLimit: 3 }),
  ).toStrictEqual(expected);
});
