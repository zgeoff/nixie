import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import {
  buildMockInputAddedRecord,
  buildMockMessageRecord,
  buildMockRequestEndedRecord,
  buildMockRequestStartedRecord,
} from '@heynixie/models/test-utils';
import { toolCalledCodec, toolResultCodec } from '@heynixie/tools/records';
import { pickStepState } from './pick-step-state';
import type { StepState } from './types';

test.each<[string, LogRecord[], StepState]>([
  ['no record after the commit', [], { kind: 'needs_request', openRequest: null }],
  [
    'a request with no end',
    [buildMockRequestStartedRecord({ sequence: 10 })],
    { kind: 'needs_request', openRequest: 10 },
  ],
  [
    'a request that ended with no message',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({ sequence: 11, request: 10 }),
    ],
    { kind: 'needs_request', openRequest: null },
  ],
  [
    'an aborted request, then a second request with no end',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestEndedRecord({ sequence: 11, request: 10, outcome: 'aborted' }),
      buildMockRequestStartedRecord({ sequence: 12 }),
    ],
    { kind: 'needs_request', openRequest: 12 },
  ],
  [
    "a compaction's message and nothing after it",
    [
      buildMockRequestStartedRecord({ sequence: 10, purpose: 'compaction' }),
      buildMockMessageRecord({ sequence: 11, request: 10 }),
    ],
    { kind: 'needs_request', openRequest: null },
  ],
  [
    'a message that calls no tool',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({ sequence: 11, request: 10 }),
    ],
    { kind: 'needs_commit', message: 11 },
  ],
  [
    'a message whose stop is the output cap',
    [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({ sequence: 11, request: 10, stop: 'output_cap' }),
    ],
    { kind: 'needs_commit', message: 11 },
  ],
  [
    'a compaction, then a turn request with no end',
    [
      buildMockRequestStartedRecord({ sequence: 10, purpose: 'compaction' }),
      buildMockMessageRecord({ sequence: 11, request: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
    ],
    { kind: 'needs_request', openRequest: 12 },
  ],
])('it gives what a step does next for %s', (_title, records, expected) => {
  expect(pickStepState(records)).toStrictEqual(expected);
});

test('it gives an open round with no intent for a message with 2 calls and no tool_called', () => {
  const records = [
    buildMockRequestStartedRecord({ sequence: 10 }),
    buildMockMessageRecord({
      sequence: 11,
      request: 10,
      content: [
        { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } },
        { type: 'call', id: 'toolu_02', name: 'beds.read', input: { bed: '4' } },
      ],
    }),
  ];

  expect(pickStepState(records)).toStrictEqual({
    kind: 'open_round',
    message: 11,
    calls: [
      { callKey: '11:0', intent: null, result: null },
      { callKey: '11:1', intent: null, result: null },
    ],
  });
});

test('it gives the state of each call: an intent alone, a result with no input record, and a result with its input record', () => {
  const records = [
    buildMockRequestStartedRecord({ sequence: 10 }),
    buildMockMessageRecord({
      sequence: 11,
      request: 10,
      content: [
        { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } },
        { type: 'call', id: 'toolu_02', name: 'beds.read', input: { bed: '4' } },
        { type: 'call', id: 'toolu_03', name: 'beds.read', input: { bed: '5' } },
      ],
    }),
    buildMockLogRecord({
      sequence: 12,
      kind: 'tool_called',
      thread: 'conversation',
      payload: toolCalledCodec.encode({
        callID: 'call-a',
        runID: 'run-1',
        toolUseID: null,
        tool: 'beds.read',
        callKey: '11:0',
      }),
    }),
    buildMockLogRecord({
      sequence: 13,
      kind: 'tool_called',
      thread: 'conversation',
      payload: toolCalledCodec.encode({
        callID: 'call-b',
        runID: 'run-1',
        toolUseID: null,
        tool: 'beds.read',
        callKey: '11:1',
      }),
    }),
    buildMockLogRecord({
      sequence: 14,
      kind: 'tool_result',
      thread: 'conversation',
      payload: toolResultCodec.encode({
        callID: 'call-b',
        runID: 'run-1',
        toolUseID: null,
        outcome: 'result',
        actionID: null,
        sources: {},
      }),
    }),
    buildMockLogRecord({
      sequence: 15,
      kind: 'tool_called',
      thread: 'conversation',
      payload: toolCalledCodec.encode({
        callID: 'call-c',
        runID: 'run-1',
        toolUseID: null,
        tool: 'beds.read',
        callKey: '11:2',
      }),
    }),
    buildMockLogRecord({
      sequence: 16,
      kind: 'tool_result',
      thread: 'conversation',
      payload: toolResultCodec.encode({
        callID: 'call-c',
        runID: 'run-1',
        toolUseID: null,
        outcome: 'result',
        actionID: null,
        sources: {},
      }),
    }),
    buildMockInputAddedRecord({
      sequence: 17,
      payload: { source: 'tool', callKey: '11:2', result: 16 },
      messages: [
        {
          role: 'result',
          call: 2,
          isError: false,
          content: [{ type: 'text', text: 'Bed 5 is bare.' }],
        },
      ],
    }),
  ];

  expect(pickStepState(records)).toStrictEqual({
    kind: 'open_round',
    message: 11,
    calls: [
      { callKey: '11:0', intent: 12, result: null },
      { callKey: '11:1', intent: 13, result: 14 },
      { callKey: '11:2', intent: 15, result: 16 },
    ],
  });
});

test('it maps results stored out of call order to the calls they answer', () => {
  const records = [
    buildMockRequestStartedRecord({ sequence: 10 }),
    buildMockMessageRecord({
      sequence: 11,
      request: 10,
      content: [
        { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } },
        { type: 'call', id: 'toolu_02', name: 'beds.read', input: { bed: '4' } },
      ],
    }),
    buildMockLogRecord({
      sequence: 12,
      kind: 'tool_called',
      thread: 'conversation',
      payload: toolCalledCodec.encode({
        callID: 'call-b',
        runID: 'run-1',
        toolUseID: null,
        tool: 'beds.read',
        callKey: '11:1',
      }),
    }),
    buildMockLogRecord({
      sequence: 13,
      kind: 'tool_called',
      thread: 'conversation',
      payload: toolCalledCodec.encode({
        callID: 'call-a',
        runID: 'run-1',
        toolUseID: null,
        tool: 'beds.read',
        callKey: '11:0',
      }),
    }),
    buildMockLogRecord({
      sequence: 14,
      kind: 'tool_result',
      thread: 'conversation',
      payload: toolResultCodec.encode({
        callID: 'call-a',
        runID: 'run-1',
        toolUseID: null,
        outcome: 'result',
        actionID: null,
        sources: {},
      }),
    }),
    buildMockLogRecord({
      sequence: 15,
      kind: 'tool_result',
      thread: 'conversation',
      payload: toolResultCodec.encode({
        callID: 'call-b',
        runID: 'run-1',
        toolUseID: null,
        outcome: 'result',
        actionID: null,
        sources: {},
      }),
    }),
  ];

  expect(pickStepState(records)).toStrictEqual({
    kind: 'open_round',
    message: 11,
    calls: [
      { callKey: '11:0', intent: 13, result: 14 },
      { callKey: '11:1', intent: 12, result: 15 },
    ],
  });
});

test('it gives a commit once every call of the message has its input record', () => {
  const records = [
    buildMockRequestStartedRecord({ sequence: 10 }),
    buildMockMessageRecord({
      sequence: 11,
      request: 10,
      content: [
        { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } },
        { type: 'call', id: 'toolu_02', name: 'beds.read', input: { bed: '4' } },
      ],
    }),
    buildMockInputAddedRecord({
      sequence: 13,
      payload: { source: 'tool', callKey: '11:1', result: 12 },
      messages: [
        {
          role: 'result',
          call: 1,
          isError: false,
          content: [{ type: 'text', text: 'Bed 4 holds leeks.' }],
        },
      ],
    }),
    buildMockInputAddedRecord({
      sequence: 15,
      payload: { source: 'tool', callKey: '11:0', result: 14 },
      messages: [
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
        },
      ],
    }),
  ];

  expect(pickStepState(records)).toStrictEqual({ kind: 'needs_commit', message: 11 });
});

test('it still lists the calls of a message whose key a forget removed', () => {
  const message = buildMockMessageRecord({ sequence: 11, request: 10, calls: 1 });

  const records = [
    buildMockRequestStartedRecord({ sequence: 10 }),
    { ...message, erasable: { status: 'shredded' } } satisfies LogRecord,
  ];

  expect(pickStepState(records)).toStrictEqual({
    kind: 'open_round',
    message: 11,
    calls: [{ callKey: '11:0', intent: null, result: null }],
  });
});

test('it keeps a call open when its input record holds the result of another call', () => {
  const records = [
    buildMockRequestStartedRecord({ sequence: 2 }),
    buildMockMessageRecord({
      sequence: 3,
      request: 2,
      content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
    }),
    buildMockInputAddedRecord({
      sequence: 5,
      payload: { source: 'tool', callKey: '3:0', result: 4 },
      messages: [
        {
          role: 'result',
          call: 1,
          isError: false,
          content: [{ type: 'text', text: 'Bed 4 holds leeks.' }],
        },
      ],
    }),
  ];

  expect(pickStepState(records)).toStrictEqual({
    kind: 'open_round',
    message: 3,
    calls: [{ callKey: '3:0', intent: null, result: null }],
  });
});

test('it counts a call answered by an input record whose key a forget removed', () => {
  const input = buildMockInputAddedRecord({
    sequence: 13,
    payload: { source: 'tool', callKey: '11:0', result: 12 },
  });

  const records = [
    buildMockRequestStartedRecord({ sequence: 10 }),
    buildMockMessageRecord({ sequence: 11, request: 10, calls: 1 }),
    { ...input, erasable: { status: 'shredded' } } satisfies LogRecord,
  ];

  expect(pickStepState(records)).toStrictEqual({ kind: 'needs_commit', message: 11 });
});
