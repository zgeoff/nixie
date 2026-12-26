import { expect, test } from 'bun:test';
import { buildMockThreadRecord } from '../test-utils/build-mock-thread-record.ts';
import { collectStretch } from './collect-stretch.ts';

function setupTest() {
  return {
    called: (sequence: number) =>
      buildMockThreadRecord({
        sequence,
        kind: 'tool_called',
        callSequence: sequence,
        payload: { tool: 'notebook.read' },
        content: { kind: 'open', fields: { input: { noteID: 'bed' } } },
      }),
    returned: (sequence: number, callSequence: number) =>
      buildMockThreadRecord({
        sequence,
        kind: 'tool_result',
        callSequence,
        payload: { outcome: 'result' },
        content: { kind: 'open', fields: { result: { body: 'Dry.' } } },
      }),
  };
}

test('it puts each tool use at the message before it, and those ahead of the first message below that one', () => {
  const ctx = setupTest();

  const stretch = collectStretch(
    [
      buildMockThreadRecord({ sequence: 1, kind: 'owner_message', messageSeq: 101 }),
      ctx.called(2),
      ctx.returned(3, 2),
      ctx.called(4),
      buildMockThreadRecord({ sequence: 5, kind: 'owner_message', messageSeq: 102 }),
      ctx.called(6),
      ctx.called(7),
      buildMockThreadRecord({ sequence: 8, kind: 'model.reply', messageSeq: 103 }),
    ],
    { thread: 'conversation', firstSequence: 2, lastSequence: 8 },
  );

  expect({
    ...stretch,
    toolUses: stretch.toolUses.map((use) => [use.seq, use.position, use.atMs]),
  }).toStrictEqual({
    firstSeq: 102,
    lastSeq: 103,
    recordCount: 6,
    toolUses: [
      [102, -2, 2000],
      [102, -1, 4000],
      [102, 1, 6000],
      [102, 2, 7000],
    ],
    unseenMessages: 0,
  });
});

test('it keeps the v1 places of a stretch with no message', () => {
  const ctx = setupTest();

  const stretch = collectStretch([ctx.called(4), ctx.returned(5, 4)], {
    thread: 'conversation',
    firstSequence: 4,
    lastSequence: 5,
  });

  expect(stretch).toStrictEqual({
    firstSeq: 4,
    lastSeq: 5,
    recordCount: 1,
    toolUses: [
      {
        seq: 4,
        position: 0,
        atMs: 4000,
        name: 'notebook.read',
        outcome: 'done',
        input: '{"noteID":"bed"}',
        result: '{"body":"Dry."}',
      },
    ],
    unseenMessages: 0,
  });
});

test.each([
  ['began before it', { firstSequence: 5, lastSequence: 6 }],
  ['ended after it', { firstSequence: 3, lastSequence: 4 }],
])('it brings a tool use whole that %s', (_case, span) => {
  const ctx = setupTest();

  const stretch = collectStretch([ctx.called(4), ctx.returned(5, 4)], {
    thread: 'conversation',
    ...span,
  });

  expect(stretch.toolUses.map((use) => [use.input, use.result])).toStrictEqual([
    ['{"noteID":"bed"}', '{"body":"Dry."}'],
  ]);
});

test('it takes the result that ended a tool use, over the one that said it waits', () => {
  const ctx = setupTest();

  const stretch = collectStretch(
    [
      ctx.called(1),
      buildMockThreadRecord({
        sequence: 2,
        kind: 'tool_result',
        callSequence: 1,
        payload: { outcome: 'queued' },
        content: { kind: 'open', fields: { message: 'Waiting for a yes.' } },
      }),
      ctx.returned(3, 1),
    ],
    { thread: 'conversation', firstSequence: 1, lastSequence: 3 },
  );

  expect(stretch.toolUses.map((use) => [use.outcome, use.result])).toStrictEqual([
    ['done', '{"body":"Dry."}'],
  ]);
});

test('it keeps the name and outcome of a tool use whose words v1 forgot', () => {
  const ctx = setupTest();

  const stretch = collectStretch(
    [
      { ...ctx.called(1), content: { kind: 'gone' } },
      { ...ctx.returned(2, 1), content: { kind: 'gone' } },
    ],
    { thread: 'conversation', firstSequence: 1, lastSequence: 2 },
  );

  expect(stretch.toolUses).toStrictEqual([
    {
      seq: 1,
      position: 0,
      atMs: 1000,
      name: 'notebook.read',
      outcome: 'done',
      input: null,
      result: null,
    },
  ]);
});

test("it counts the messages of a task's thread, which v2 has nowhere to show", () => {
  const stretch = collectStretch(
    [
      buildMockThreadRecord({ sequence: 1, kind: 'owner_message', thread: 'gardenrun1' }),
      buildMockThreadRecord({ sequence: 2, kind: 'model.reply', thread: 'gardenrun1' }),
      buildMockThreadRecord({ sequence: 3, kind: 'model.reply' }),
    ],
    { thread: 'gardenrun1', firstSequence: 1, lastSequence: 3 },
  );

  expect(stretch.unseenMessages).toBe(2);
});

test.each([
  {
    name: 'done after a wait',
    first: 'queued',
    status: 'done',
    reason: null,
    fields: { result: { body: 'Sent.' } },
    outcome: 'done',
    result: '{"body":"Sent."}',
  },
  {
    name: 'failed after a wait',
    first: 'queued',
    status: 'failed',
    reason: 'connector_failed',
    fields: { message: 'The bed is locked.' },
    outcome: 'failed',
    result: 'The bed is locked.',
  },
  {
    name: 'declined',
    first: 'queued',
    status: 'failed',
    reason: 'declined',
    fields: {},
    outcome: 'failed',
    result: 'declined',
  },
  {
    name: 'settled after nobody could tell',
    first: 'unknown',
    status: 'done',
    reason: null,
    fields: { result: { body: 'Sent.' } },
    outcome: 'done',
    result: '{"body":"Sent."}',
  },
])('it takes what the action came to over an earlier result, for one $name', (row) => {
  const ctx = setupTest();

  const stretch = collectStretch(
    [
      ctx.called(1),
      buildMockThreadRecord({
        sequence: 2,
        kind: 'tool_result',
        callSequence: 1,
        payload: { outcome: row.first },
        content: { kind: 'open', fields: { message: 'Not settled yet.' } },
      }),
      buildMockThreadRecord({
        sequence: 3,
        kind: 'action.outcome',
        callSequence: 1,
        payload: { status: row.status, reason: row.reason },
        content: { kind: 'open', fields: row.fields },
      }),
    ],
    { thread: 'conversation', firstSequence: 1, lastSequence: 2 },
  );

  expect(stretch.toolUses.map((use) => [use.outcome, use.result])).toStrictEqual([
    [row.outcome, row.result],
  ]);
});

test('it takes the words of the result that an outcome names', () => {
  const ctx = setupTest();

  const stretch = collectStretch(
    [
      ctx.called(1),
      ctx.returned(2, 1),
      buildMockThreadRecord({
        sequence: 3,
        kind: 'action.outcome',
        callSequence: 1,
        payload: { status: 'done', resultSequence: 2 },
      }),
    ],
    { thread: 'conversation', firstSequence: 1, lastSequence: 3 },
  );

  expect(stretch.toolUses.map((use) => [use.outcome, use.result])).toStrictEqual([
    ['done', '{"body":"Dry."}'],
  ]);
});

test.each([
  {
    name: 'fails a call that you approved and its tool refused',
    records: [
      { kind: 'tool_result', payload: { outcome: 'queued' }, fields: { message: 'Waiting.' } },
      {
        kind: 'tool_result',
        payload: { outcome: 'result' },
        fields: { result: { refused: 'busy' } },
      },
      {
        kind: 'action.outcome',
        payload: { status: 'failed', reason: 'refused', resultSequence: 3 },
        fields: {},
      },
    ],
    outcome: 'failed',
    result: '{"refused":"busy"}',
  },
  {
    name: 'takes an outcome over a wait that v1 wrote after it',
    records: [
      {
        kind: 'action.outcome',
        payload: { status: 'done' },
        fields: { result: { body: 'Sent.' } },
      },
      { kind: 'tool_result', payload: { outcome: 'queued' }, fields: { message: 'queued as 1' } },
    ],
    outcome: 'done',
    result: '{"body":"Sent."}',
  },
  {
    name: 'fails a call that you declined before v1 queued it',
    records: [
      { kind: 'tool_result', payload: { outcome: 'queued' }, fields: { message: 'Waiting.' } },
      {
        kind: 'proposals.settled',
        payload: { status: 'failed', reason: 'declined' },
        fields: {},
      },
    ],
    outcome: 'failed',
    result: 'declined',
  },
])('it $name', (row) => {
  const ctx = setupTest();

  const ends = row.records.map((record, index) =>
    buildMockThreadRecord({
      sequence: index + 2,
      kind: record.kind,
      callSequence: 1,
      payload: record.payload,
      content: { kind: 'open', fields: record.fields },
    }),
  );

  const stretch = collectStretch([ctx.called(1), ...ends], {
    thread: 'conversation',
    firstSequence: 1,
    lastSequence: 1,
  });

  expect(stretch.toolUses.map((use) => [use.outcome, use.result])).toStrictEqual([
    [row.outcome, row.result],
  ]);
});

test('it counts what was said on a phone call, which no thread of v2 holds', () => {
  const stretch = collectStretch(
    [
      buildMockThreadRecord({ sequence: 1, kind: 'owner_message', messageSeq: 101 }),
      buildMockThreadRecord({ sequence: 2, kind: 'call.spoke' }),
    ],
    { thread: 'conversation', firstSequence: 1, lastSequence: 2 },
  );

  expect(stretch.unseenMessages).toBe(1);
});
