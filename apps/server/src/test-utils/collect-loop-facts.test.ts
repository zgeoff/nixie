import { expect, test } from 'bun:test';
import { collectLoopFacts } from './collect-loop-facts';

test('it joins each result to its call by call ID and each tool input by call key and result sequence', () => {
  const records = [
    { kind: 'model.request_started', sequence: 10, payload: { inputHash: 'sha256:a' } },
    { kind: 'model.message', sequence: 11, payload: { request: 10 } },
    {
      kind: 'tool_called',
      sequence: 12,
      payload: { callID: 'call-a', callKey: '11:0', tool: 'time.now' },
    },
    { kind: 'tool_result', sequence: 13, payload: { callID: 'call-a' } },
    {
      kind: 'model.input_added',
      sequence: 14,
      payload: { source: 'tool', callKey: '11:0', result: 13 },
    },
    {
      kind: 'tool_called',
      sequence: 15,
      payload: { callID: 'call-b', callKey: '11:1', tool: 'test.send' },
    },
    { kind: 'tool_result', sequence: 16, payload: { callID: 'call-b', actionID: 'action-1' } },
    {
      kind: 'model.input_added',
      sequence: 17,
      payload: { source: 'tool', callKey: '11:1', result: 16 },
    },
    {
      kind: 'model.input_added',
      sequence: 18,
      payload: { source: 'tool', callKey: '11:1', result: 16 },
    },
    { kind: 'tool_result', sequence: 19, payload: { callID: 'call-z' } },
    {
      kind: 'model.input_added',
      sequence: 20,
      payload: { source: 'tool', callKey: '99:0', result: 19 },
    },
    { kind: 'model.input_added', sequence: 21, payload: { source: 'inbox' } },
  ];

  expect(collectLoopFacts(records, [{ actionID: 'action-1' }])).toStrictEqual({
    calls: [
      { callKey: '11:0', tool: 'time.now', results: 1, inputs: 1, hasAction: false },
      { callKey: '11:1', tool: 'test.send', results: 1, inputs: 2, hasAction: true },
    ],
    strayResults: 1,
    strayInputs: 1,
    missingActions: 0,
    requests: 1,
    repeatedRequests: 0,
    messages: 1,
    requestEnds: [],
    turnEnds: [],
    keptReplies: 0,
    voidedKeptReplies: 0,
  });
});

test('it counts a tool input that names another result as stray, and a result that names an action the queue lacks as missing', () => {
  const records = [
    {
      kind: 'tool_called',
      sequence: 12,
      payload: { callID: 'call-a', callKey: '11:0', tool: 'time.now' },
    },
    { kind: 'tool_result', sequence: 13, payload: { callID: 'call-a' } },
    {
      kind: 'model.input_added',
      sequence: 14,
      payload: { source: 'tool', callKey: '11:0', result: 16 },
    },
    {
      kind: 'tool_called',
      sequence: 15,
      payload: { callID: 'call-b', callKey: '11:1', tool: 'test.send' },
    },
    { kind: 'tool_result', sequence: 16, payload: { callID: 'call-b', actionID: 'action-9' } },
    {
      kind: 'model.input_added',
      sequence: 17,
      payload: { source: 'tool', callKey: '11:1', result: 16 },
    },
  ];

  expect(collectLoopFacts(records, [{ actionID: 'action-1' }])).toStrictEqual({
    calls: [
      { callKey: '11:0', tool: 'time.now', results: 1, inputs: 0, hasAction: false },
      { callKey: '11:1', tool: 'test.send', results: 1, inputs: 1, hasAction: false },
    ],
    strayResults: 0,
    strayInputs: 1,
    missingActions: 1,
    requests: 0,
    repeatedRequests: 0,
    messages: 0,
    requestEnds: [],
    turnEnds: [],
    keptReplies: 0,
    voidedKeptReplies: 0,
  });
});

test('it counts a request whose input hash an earlier one holds, lists each request end and turn end, and counts the kept replies a void names', () => {
  const records = [
    { kind: 'model.request_started', sequence: 10, payload: { inputHash: 'sha256:a' } },
    { kind: 'model.request_ended', sequence: 11, payload: { outcome: 'interrupted' } },
    { kind: 'model.request_started', sequence: 12, payload: { inputHash: 'sha256:a' } },
    {
      kind: 'model.request_ended',
      sequence: 13,
      payload: { outcome: 'failed', error: 'guest', isEstimated: true },
    },
    { kind: 'model.request_started', sequence: 14, payload: { inputHash: 'sha256:b' } },
    { kind: 'model.reply', sequence: 15, payload: { isKept: true } },
    { kind: 'model.reply', sequence: 16, payload: { isKept: true } },
    { kind: 'model.reply', sequence: 17, payload: {} },
    { kind: 'model.reply_voided', sequence: 18, payload: { replySequence: 16 } },
    { kind: 'model.reply_voided', sequence: 19, payload: { replySequence: 17 } },
    { kind: 'model.turn_ended', sequence: 20, payload: { outcome: 'finished' } },
  ];

  expect(collectLoopFacts(records, [])).toStrictEqual({
    calls: [],
    strayResults: 0,
    strayInputs: 0,
    missingActions: 0,
    requests: 3,
    repeatedRequests: 1,
    messages: 0,
    requestEnds: ['interrupted', 'failed:guest estimated'],
    turnEnds: ['finished'],
    keptReplies: 2,
    voidedKeptReplies: 1,
  });
});
