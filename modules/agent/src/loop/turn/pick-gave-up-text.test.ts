import { expect, test } from 'bun:test';
import type { FailureKind } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import { pickGaveUpText } from './pick-gave-up-text.ts';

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
  {
    title: 'the last error of the turn',
    records: ['overloaded', 'invalid_request'],
    text: "A thread's turn failed and stopped, the last request with invalid_request.",
  },
  {
    title: 'no error for a turn with no failed request',
    records: [],
    text: "A thread's turn failed and stopped.",
  },
] as const)('#pickGaveUpText names $title', (row) => {
  const ctx = setupTest();
  const failures = row.records.map((error) => ctx.failed(error));

  expect(pickGaveUpText([...failures, ctx.ended('failed')])).toBe(row.text);
});

test('#pickGaveUpText reads the turn that gave up and none before it', () => {
  const ctx = setupTest();
  const cut = { ...ctx.failed(null), cutBy: 'restart' } as const;

  expect(
    pickGaveUpText([ctx.failed('billing'), ctx.ended('interrupted'), cut, ctx.ended('failed')]),
  ).toBe("A thread's turn failed and stopped, the last request because nixie restarted.");
});
