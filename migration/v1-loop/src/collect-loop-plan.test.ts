import { expect, test } from 'bun:test';
import { collectLoopPlan } from './collect-loop-plan.ts';
import type { HistoryEvent } from './types.ts';

function setupTest() {
  return {
    message: (eventID: string, v1Sequence: number): HistoryEvent => ({
      eventID,
      v1Sequence,
      atMs: v1Sequence * 1000,
      v1Kind: 'owner_message',
      content: { kind: 'present', payload: null },
    }),
    summary: (v1Sequence: number, throughSequence: number | null): HistoryEvent => ({
      eventID: `s-${v1Sequence}`,
      v1Sequence,
      atMs: v1Sequence * 1000,
      v1Kind: 'model.session_summarized',
      content:
        throughSequence === null
          ? { kind: 'erased' }
          : {
              kind: 'present',
              payload: {
                fields: { text: `summary ${v1Sequence}` },
                payload: { throughSequence },
              },
            },
    }),
  };
}

test('it plans the newest summary with the newest message it covers', () => {
  const ctx = setupTest();

  const history = [
    ctx.message('m-1', 1),
    ctx.summary(2, 1),
    ctx.message('m-3', 3),
    ctx.summary(4, 3),
  ];

  const messages = [
    { messageID: 'm-1', atMs: 1000 },
    { messageID: 'm-3', atMs: 3000 },
  ];

  expect(collectLoopPlan(history, messages)).toStrictEqual({
    summary: { text: 'summary 4', atMs: 4000, throughMessageID: 'm-3', eventID: 's-4' },
    last: { messageID: 'm-3', atMs: 3000 },
  });
});

test('it plans no summary when v1 forgot its newest one', () => {
  const ctx = setupTest();
  const history = [ctx.message('m-1', 1), ctx.summary(2, 1), ctx.summary(3, null)];
  const messages = [{ messageID: 'm-1', atMs: 1000 }];

  expect(collectLoopPlan(history, messages)).toStrictEqual({
    summary: null,
    last: { messageID: 'm-1', atMs: 1000 },
  });
});

test('it plans a summary that covers no imported message', () => {
  const ctx = setupTest();
  const history = [ctx.summary(1, 0), ctx.message('m-2', 2)];
  const messages = [{ messageID: 'm-2', atMs: 2000 }];

  expect(collectLoopPlan(history, messages)).toStrictEqual({
    summary: { text: 'summary 1', atMs: 1000, throughMessageID: null, eventID: 's-1' },
    last: { messageID: 'm-2', atMs: 2000 },
  });
});
