import { expect, test } from 'bun:test';
import type { FailureKind } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import { pickTurnsReport } from './pick-turns-report.ts';

function setupTest() {
  const base = { seq: 1, eventID: 'e-1', atMs: 1, erased: false } as const;

  return {
    failed: (error: FailureKind | null): LoopRecord => ({
      ...base,
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'r-1',
      purpose: 'turn',
      outcome: error === null ? 'interrupted' : 'failed',
      error,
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
  { title: 'a request failed and the turn tries again', errors: ['overloaded'], end: null },
  { title: 'the user stopped a turn that had failed', errors: ['overloaded'], end: 'interrupted' },
] as const)('it is ready when $title', (row) => {
  const ctx = setupTest();
  const ends = row.end === null ? [] : [ctx.ended(row.end)];

  expect(pickTurnsReport([...row.errors.map(ctx.failed), ...ends])).toStrictEqual({
    isReady: true,
  });
});

test.each([
  {
    title: 'a turn gives up',
    errors: ['server_error', null, 'overloaded', 'overloaded'],
    end: 'failed',
    reason: "The conversation's last 3 model requests failed, the last with overloaded.",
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

  expect(pickTurnsReport([...row.errors.map(ctx.failed), ...ends])).toStrictEqual({
    isReady: false,
    reason: row.reason,
  });
});

test('it says that restarts cut the requests of a turn that gave up', () => {
  const ctx = setupTest();
  const cut = { ...ctx.failed(null), cutBy: 'restart' } as const;

  expect(pickTurnsReport([cut, cut, cut, ctx.ended('failed')])).toStrictEqual({
    isReady: false,
    reason: "The conversation's last 3 model requests failed, the last because nixie restarted.",
  });
});

test('it stays not ready when the user stops the turn after one that gave up', () => {
  const ctx = setupTest();

  expect(
    pickTurnsReport([ctx.failed('billing'), ctx.ended('failed'), ctx.ended('interrupted')]),
  ).toStrictEqual({
    isReady: false,
    reason: "The conversation's last model request failed, the last with billing.",
  });
});
