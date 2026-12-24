import { expect, test } from 'bun:test';
import { buildMockThreadRecord } from '../test-utils/build-mock-thread-record.ts';
import { collectStretch } from './collect-stretch.ts';

function setupTest() {
  return {
    called: (sequence: number, callID: string) =>
      buildMockThreadRecord({
        sequence,
        kind: 'tool_called',
        payload: { callID, tool: 'notebook.read' },
        content: { kind: 'open', fields: { input: { noteID: 'bed' } } },
      }),
    returned: (sequence: number, callID: string) =>
      buildMockThreadRecord({
        sequence,
        kind: 'tool_result',
        payload: { callID, outcome: 'result' },
        content: { kind: 'open', fields: { result: { body: 'Dry.' } } },
      }),
  };
}

test('it puts each tool use at the message before it, and those ahead of the first message below that one', () => {
  const ctx = setupTest();

  const stretch = collectStretch(
    [
      buildMockThreadRecord({ sequence: 1, kind: 'owner_message', messageSeq: 101 }),
      ctx.called(2, 'a'),
      ctx.returned(3, 'a'),
      ctx.called(4, 'b'),
      buildMockThreadRecord({ sequence: 5, kind: 'owner_message', messageSeq: 102 }),
      ctx.called(6, 'c'),
      ctx.called(7, 'd'),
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

  const stretch = collectStretch([ctx.called(4, 'a'), ctx.returned(5, 'a')], {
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

  const stretch = collectStretch([ctx.called(4, 'a'), ctx.returned(5, 'a')], {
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
      ctx.called(1, 'a'),
      buildMockThreadRecord({
        sequence: 2,
        kind: 'tool_result',
        payload: { callID: 'a', outcome: 'queued' },
        content: { kind: 'open', fields: { message: 'Waiting for a yes.' } },
      }),
      ctx.returned(3, 'a'),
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
      { ...ctx.called(1, 'a'), content: { kind: 'gone' } },
      { ...ctx.returned(2, 'a'), content: { kind: 'gone' } },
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
