import { expect, test } from 'bun:test';
import { match } from 'ts-pattern';
import type { LoopRecord } from '../state/types.ts';
import { collectSentOrder } from './collect-sent-order.ts';

function setupTest() {
  return {
    build: (kind: string, eventID: string, turnID = 'turn-1'): LoopRecord => {
      const base = { seq: 1, atMs: 1, erased: false, eventID, turnID };

      return match(kind)
        .returnType<LoopRecord>()
        .with('input', () => ({
          ...base,
          kind: 'input',
          zone: 'UTC',
          wake: false,
          messageID: eventID,
          source: { type: 'chat.message', id: eventID },
          sentAtMs: 1,
        }))
        .with('context', () => ({
          ...base,
          kind: 'context',
          zone: 'UTC',
          shownItems: [],
        }))
        .otherwise(() => ({
          ...base,
          kind: 'message',
          requestID: 'request-1',
          stop: 'tool_uses',
          toolUses: [],
          contextTokens: null,
          reply: null,
        }));
    },
  };
}

test.each([
  { recorded: [], sent: [] },
  {
    recorded: [
      ['input', 'hello'],
      ['context', 'memories'],
    ],
    sent: ['memories', 'hello'],
  },
  {
    recorded: [
      ['input', 'hello'],
      ['input', 'and'],
      ['context', 'memories'],
    ],
    sent: ['memories', 'hello', 'and'],
  },
  {
    recorded: [
      ['input', 'hello'],
      ['context', 'memories'],
      ['message', 'answer'],
      ['input', 'wait'],
      ['context', 'more memories'],
    ],
    sent: ['memories', 'hello', 'answer', 'more memories', 'wait'],
  },
])('it sends the records $recorded as $sent', (row) => {
  const ctx = setupTest();
  const records = row.recorded.map(([kind = '', eventID = '']) => ctx.build(kind, eventID));

  expect(collectSentOrder(records).map((record) => record.eventID)).toStrictEqual([...row.sent]);
});

test('it sends each result straight after the answer that made the call, before a message that joined', () => {
  const ctx = setupTest();
  const base = { seq: 1, atMs: 1, erased: false, turnID: 'turn-1' } as const;

  const buildResult = (toolUseID: string): LoopRecord => ({
    ...base,
    eventID: `result of ${toolUseID}`,
    kind: 'tool-use-ended',
    toolUseID,
    outcome: 'done',
    shownItems: [],
    loads: [],
    endsTurn: false,
    hasChanged: false,
  });

  const records: LoopRecord[] = [
    ctx.build('input', 'hello'),
    {
      ...base,
      eventID: 'answer',
      kind: 'message',
      requestID: 'request-1',
      stop: 'tool_uses',
      toolUses: [
        { id: 'call-1', name: 'seeds_read' },
        { id: 'call-2', name: 'seeds_read' },
      ],
      contextTokens: null,
      reply: null,
    },
    ctx.build('input', 'wait'),
    buildResult('call-1'),
    buildResult('call-2'),
    ctx.build('context', 'memories'),
  ];

  expect(collectSentOrder(records).map((record) => record.eventID)).toStrictEqual([
    'hello',
    'answer',
    'result of call-1',
    'result of call-2',
    'memories',
    'wait',
  ]);
});

test('it leaves the messages of an earlier turn before a context', () => {
  const ctx = setupTest();
  const records = [ctx.build('input', 'old', 'turn-0'), ctx.build('context', 'memories')];

  expect(collectSentOrder(records).map((record) => record.eventID)).toStrictEqual([
    'old',
    'memories',
  ]);
});
