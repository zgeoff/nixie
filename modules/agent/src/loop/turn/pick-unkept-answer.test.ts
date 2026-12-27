import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { pickUnkeptAnswer } from './pick-unkept-answer.ts';
import type { AnsweredRequest } from './types.ts';

function setupTest() {
  const answer: AnsweredRequest = {
    kind: 'answer',
    reservation: null,
    requestID: 'r-1',
    startedAtMs: 1,
    startedSeq: 1,
    sentTo: { provider: 'scripted', model: 'scripted' },
    event: {
      kind: 'answer',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Hello.' }],
        source: { provider: 'scripted', api: 'scripted', model: 'scripted' },
      },
      stop: 'end',
    },
    sentIDs: { records: new Set<string>(), files: [] },
  };

  const records: readonly LoopRecord[] = [
    {
      seq: 1,
      eventID: 'e-1',
      atMs: 1,
      erased: false,
      kind: 'request-started',
      turnID: 't-1',
      requestID: 'r-1',
      purpose: 'turn',
      contextWindow: 1000,
      choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
    },
    {
      seq: 2,
      eventID: 'e-2',
      atMs: 2,
      erased: false,
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'r-1',
      purpose: 'turn',
      outcome: 'failed',
      error: 'unknown',
    },
  ];

  return { answer, records };
}

test('it gives the refused answer while nothing came since its request', () => {
  const ctx = setupTest();

  expect(pickUnkeptAnswer(ctx.answer, ctx.records)).toBe(ctx.answer);
});

test('it gives none once a message joined that the answer never read', () => {
  const ctx = setupTest();

  const picked = pickUnkeptAnswer(ctx.answer, [
    ...ctx.records,
    {
      seq: 3,
      eventID: 'e-3',
      atMs: 3,
      erased: false,
      kind: 'input',
      turnID: 't-1',
      wake: true,
      key: 'clock-1',
    },
  ]);

  expect(picked).toBeNull();
});

test('it gives none for a request that is no longer the newest', () => {
  const ctx = setupTest();

  expect(pickUnkeptAnswer({ ...ctx.answer, requestID: 'r-0' }, ctx.records)).toBeNull();
});
