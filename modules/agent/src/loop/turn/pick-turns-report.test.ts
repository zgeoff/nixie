import { expect, test } from 'bun:test';
import type { FailureKind } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import { pickTurnsReport } from './pick-turns-report.ts';

function setupTest() {
  const base = { seq: 1, eventID: 'e-1', atMs: 1, erased: false } as const;

  return {
    failed: (error: FailureKind | null, purpose: 'turn' | 'compaction' = 'turn'): LoopRecord => ({
      ...base,
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'r-1',
      purpose,
      outcome: error === null ? 'interrupted' : 'failed',
      error,
    }),
    summarized: (): LoopRecord => ({
      ...base,
      kind: 'compacted',
      turnID: 't-1',
      requestID: 'r-1',
      zone: null,
    }),
    ended: (outcome: 'failed' | 'interrupted'): LoopRecord => ({
      ...base,
      kind: 'turn-ended',
      turnID: 't-1',
      outcome,
      silent: false,
      omitted: false,
    }),
  };
}

test.each([
  { title: 'nothing failed', errors: [], end: null },
  {
    title: 'the requests failed one time fewer than the limit and the turn tries again',
    errors: ['overloaded', 'overloaded'],
    end: null,
  },
  { title: 'the user stopped a turn that had failed', errors: ['overloaded'], end: 'interrupted' },
] as const)('it is ready when $title', (row) => {
  const ctx = setupTest();
  const ends = row.end === null ? [] : [ctx.ended(row.end)];
  const errors = row.errors.map((error) => ctx.failed(error));

  expect(pickTurnsReport([...errors, ...ends], 3, 'the conversation')).toStrictEqual({
    isReady: true,
  });
});

test.each([
  {
    title: 'the requests of a turn that still tries again failed as many times as the limit',
    errors: ['overloaded', null, 'overloaded', 'server_error'],
    end: null,
    reason: "The conversation's last 3 model requests failed, the last with server_error.",
  },
  {
    title: 'a turn gives up',
    errors: ['overloaded', 'invalid_request'],
    end: 'failed',
    reason: "The conversation's last 2 model requests failed, the last with invalid_request.",
  },
  {
    title: 'a provider refuses a credential for the first time',
    errors: ['auth'],
    end: null,
    reason:
      "The conversation's last model request failed, the last because the provider refused the credential.",
  },
  {
    title: 'a turn fails with no failed request',
    errors: [],
    end: 'failed',
    reason: 'A turn of the conversation failed.',
  },
] as const)('it is not ready once $title', (row) => {
  const ctx = setupTest();
  const ends = row.end === null ? [] : [ctx.ended(row.end)];
  const errors = row.errors.map((error) => ctx.failed(error));

  expect(pickTurnsReport([...errors, ...ends], 3, 'the conversation')).toStrictEqual({
    isReady: false,
    reason: row.reason,
  });
});

test('it counts no failed summary and no restart towards the limit', () => {
  const ctx = setupTest();
  const cut = { ...ctx.failed(null), cutBy: 'restart' } as const;

  expect(
    pickTurnsReport(
      [ctx.failed('overloaded', 'compaction'), ctx.failed('overloaded'), cut, ctx.failed('quota')],
      3,
      'the conversation',
    ),
  ).toStrictEqual({ isReady: true });
});

test('it names only the failures it counts, once they reach the limit', () => {
  const ctx = setupTest();
  const cut = { ...ctx.failed(null), cutBy: 'restart' } as const;
  const failed = ctx.failed('overloaded');

  expect(
    pickTurnsReport(
      [failed, cut, ctx.failed('quota', 'compaction'), failed, failed, cut],
      3,
      'the conversation',
    ),
  ).toStrictEqual({
    isReady: false,
    reason: "The conversation's last 3 model requests failed, the last with overloaded.",
  });
});

test('it is ready again once the model answers with a summary after a refused credential', () => {
  const ctx = setupTest();

  expect(
    pickTurnsReport([ctx.failed('auth', 'compaction'), ctx.summarized()], 3, 'the conversation'),
  ).toStrictEqual({
    isReady: true,
  });
});

test('it counts from the start again after the model answered with a summary', () => {
  const ctx = setupTest();
  const failed = ctx.failed('overloaded');

  expect(
    pickTurnsReport([failed, failed, ctx.summarized(), failed], 3, 'the conversation'),
  ).toStrictEqual({
    isReady: true,
  });
});

test('it says that restarts cut the requests of a turn that gave up', () => {
  const ctx = setupTest();
  const cut = { ...ctx.failed(null), cutBy: 'restart' } as const;

  expect(
    pickTurnsReport([cut, cut, cut, ctx.ended('failed')], 3, 'the conversation'),
  ).toStrictEqual({
    isReady: false,
    reason: "The conversation's last 3 model requests failed, the last because nixie restarted.",
  });
});

test('it stays not ready when the user stops the turn after one that gave up', () => {
  const ctx = setupTest();

  expect(
    pickTurnsReport(
      [ctx.failed('billing'), ctx.ended('failed'), ctx.ended('interrupted')],
      3,
      'the conversation',
    ),
  ).toStrictEqual({
    isReady: false,
    reason: "The conversation's last model request failed, the last with billing.",
  });
});
