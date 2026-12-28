import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { pickTurnRoom } from './pick-turn-room.ts';

function setupTest() {
  return {
    // The records of one turn, whose places in the log count from 1.
    buildTurn: (
      kinds: readonly ('input' | 'brief' | 'answer')[],
      erasedSeq?: number,
    ): readonly LoopRecord[] =>
      kinds.map((kind, index) => {
        const id = String(index + 1);

        const base = {
          seq: index + 1,
          eventID: `event-${id}`,
          erased: index + 1 === erasedSeq,
          atMs: 0,
          turnID: 'turn-1',
        };

        return kind === 'answer'
          ? {
              ...base,
              kind: 'message',
              requestID: 'request-1',
              stop: 'tool_uses',
              toolUses: [],
              contextTokens: null,
              reply: null,
            }
          : {
              ...base,
              kind: 'input',
              wake: false,
              messageID: `message-${id}`,
              source: { type: 'threads.message', id: `message-${id}` },
              sentAtMs: 0,
              zone: 'UTC',
              ...(kind === 'brief' ? { endsBatch: true } : {}),
            };
      }),
  };
}

test.each([
  { title: '64 for a turn with no messages', turn: [], room: { count: 64, leftBeforeSeq: 0 } },
  {
    title: 'what the turn has not used since its last answer',
    turn: ['input', 'input', 'answer', 'input'],
    room: { count: 63, leftBeforeSeq: 0 },
  },
  {
    title: 'nothing behind a message that ends its batch',
    turn: ['input', 'brief'],
    room: { count: 0, leftBeforeSeq: 2 },
  },
  {
    title: '64 again after an answer, with the place that the full request ended at',
    turn: ['input', 'brief', 'answer'],
    room: { count: 64, leftBeforeSeq: 2 },
  },
  {
    title: 'nothing once 64 messages wait for the request',
    turn: Array.from({ length: 64 }, () => 'input' as const),
    room: { count: 0, leftBeforeSeq: 64 },
  },
] as const)('it gives $title', (row) => {
  const ctx = setupTest();

  expect(pickTurnRoom(ctx.buildTurn(row.turn))).toStrictEqual(row.room);
});

test('it gives the place of a full request once it is answered, so a message that came just before it waits for the next turn', () => {
  const ctx = setupTest();

  const request: LoopRecord = {
    kind: 'request-started',
    seq: 9,
    eventID: 'event-9',
    erased: false,
    atMs: 0,
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    isFull: true,
    contextWindow: 200_000,
    choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
  };

  const [answer] = ctx.buildTurn(['answer']);
  const answered = answer === undefined ? [] : [{ ...answer, seq: 10 }];

  expect(pickTurnRoom([...ctx.buildTurn(['input']), request, ...answered])).toStrictEqual({
    count: 64,
    leftBeforeSeq: 9,
  });
});

test('it keeps the place that a full request ended at once a transcript input is erased after the answer', () => {
  const ctx = setupTest();
  const full = Array.from({ length: 64 }, () => 'input' as const);
  const turn = ctx.buildTurn([...full, 'answer'], 1);

  expect(pickTurnRoom(turn)).toStrictEqual({ count: 64, leftBeforeSeq: 64 });
});

test('it gives the place of an erased transcript input to another while the request waits', () => {
  const ctx = setupTest();
  const full = Array.from({ length: 64 }, () => 'input' as const);
  const turn = ctx.buildTurn(full, 1);

  expect(pickTurnRoom(turn)).toStrictEqual({ count: 1, leftBeforeSeq: 0 });
});
