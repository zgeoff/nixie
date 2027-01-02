import { expect, test } from 'bun:test';
import type { FailureKind } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import { pickKeptFailingText } from './pick-kept-failing-text.ts';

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
  { title: 'nothing failed', errors: [] },
  {
    title: 'the requests failed one time fewer than the limit',
    errors: ['overloaded', 'overloaded'],
  },
  { title: 'a provider refused the credential once', errors: ['auth'] },
] as const)('#pickKeptFailingText finds no news when $title', (row) => {
  const ctx = setupTest();
  const records = row.errors.map((error) => ctx.failed(error));

  expect(pickKeptFailingText(records, 3)).toBeNull();
});

test.each([
  {
    title: 'the failures reach the limit',
    errors: ['overloaded', null, 'overloaded', 'server_error'],
    text: "A thread's model requests keep failing, the last with server_error.",
  },
  {
    title: 'a refused credential reaches the limit',
    errors: ['auth', 'auth', 'auth'],
    text: "A thread's model requests keep failing, the last because the provider refused the credential.",
  },
] as const)('#pickKeptFailingText says why once $title', (row) => {
  const ctx = setupTest();
  const records = row.errors.map((error) => ctx.failed(error));

  expect(pickKeptFailingText(records, 3)).toBe(row.text);
});

test('#pickKeptFailingText counts no failed summary and no restart towards the limit', () => {
  const ctx = setupTest();
  const cut = { ...ctx.failed(null), cutBy: 'restart' } as const;

  expect(
    pickKeptFailingText(
      [ctx.failed('overloaded', 'compaction'), ctx.failed('overloaded'), cut, ctx.failed('quota')],
      3,
    ),
  ).toBeNull();
});

test('#pickKeptFailingText counts from the start again after a summary', () => {
  const ctx = setupTest();
  const failed = ctx.failed('overloaded');

  expect(pickKeptFailingText([failed, failed, ctx.summarized(), failed], 3)).toBeNull();
});

test('#pickKeptFailingText counts only the turn that is open', () => {
  const ctx = setupTest();
  const failed = ctx.failed('overloaded');

  expect(pickKeptFailingText([failed, failed, ctx.ended('failed'), failed], 3)).toBeNull();
});
