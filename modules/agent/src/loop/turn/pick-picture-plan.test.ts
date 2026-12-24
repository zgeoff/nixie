import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { pickPicturePlan } from './pick-picture-plan.ts';

function setupTest() {
  return {
    limit: { count: 2, bytes: 1000 },
    pictured: (seq: number, count = 1): LoopRecord => ({
      seq,
      eventID: `e-${String(seq)}`,
      atMs: seq,
      erased: false,
      kind: 'input',
      turnID: 't-1',
      wake: false,
      messageID: `m-${String(seq)}`,
      source: { type: 'garden.note', id: `m-${String(seq)}` },
      sentAtMs: seq,
      zone: 'Asia/Tokyo',
      files: Array.from({ length: count }, (_, index) => ({
        fileID: `f-${String(seq)}-${String(index)}`,
        mediaType: 'image/png',
        bytes: 30,
      })),
    }),
    started: (seq: number): LoopRecord => ({
      seq,
      eventID: `e-${String(seq)}`,
      atMs: seq,
      erased: false,
      kind: 'request-started',
      turnID: 't-1',
      requestID: `r-${String(seq)}`,
      purpose: 'turn',
      contextWindow: 1000,
      choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'medium' },
    }),
  };
}

test('it carries every picture while they fit', () => {
  const ctx = setupTest();
  const plan = pickPicturePlan([ctx.pictured(1), ctx.started(2), ctx.pictured(3)], ctx.limit);

  expect(plan).toStrictEqual({ carried: new Set(['e-1', 'e-3']), notices: new Map() });
});

test('it leaves out the same pictures on the request after the one that cut them', () => {
  const ctx = setupTest();
  const newest = ctx.pictured(4);

  const plan = pickPicturePlan(
    [ctx.pictured(1), ctx.pictured(2), ctx.started(3), newest, ctx.started(5), ctx.pictured(6)],
    ctx.limit,
  );

  expect(plan).toStrictEqual({
    carried: new Set(['e-4', 'e-6']),
    notices: new Map([['r-5', { anchor: newest, leftOut: 2, oversized: null }]]),
  });
});

test('it tells of a message whose own pictures pass the limit', () => {
  const ctx = setupTest();
  const oversized = ctx.pictured(1, 3);
  const plan = pickPicturePlan([oversized], ctx.limit);

  expect(plan).toStrictEqual({
    carried: new Set(),
    notices: new Map([[null, { anchor: oversized, leftOut: 3, oversized: 'message' }]]),
  });
});

test('it carries none for a model that sees none', () => {
  const ctx = setupTest();

  expect(pickPicturePlan([ctx.pictured(1)], null)).toStrictEqual({
    carried: new Set(),
    notices: new Map(),
  });
});
