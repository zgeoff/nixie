import { expect, test } from 'bun:test';
import type { HeardCall } from '../types.ts';
import { collectActions } from './collect-actions.ts';

function setupTest() {
  return {
    heard: (operation: string, count: number, reason: string | null): HeardCall => ({
      operation,
      count,
      kind: reason === null ? 'done' : 'refused',
      answer: reason === null ? { ok: true, value: null } : { ok: false, kind: 'refused', reason },
      actionID: null,
      sources: [],
      isPrivate: false,
    }),
  };
}

test('it counts what became of each operation, and leaves out what is no action', () => {
  const ctx = setupTest();

  const actions = collectActions([
    ctx.heard('scripts.help', 1, null),
    ctx.heard('shed.look', 1, null),
    ctx.heard('shed.look', 2, 'it is locked'),
    ctx.heard('shed.look', 3, null),
  ]);

  expect(actions).toStrictEqual([
    { operation: 'shed.look', became: 'done', times: 2 },
    { operation: 'shed.look', became: 'refused', times: 1, why: 'it is locked' },
  ]);
});

test('it gives a call that the user changed a line of its own', () => {
  const ctx = setupTest();

  const actions = collectActions([
    ctx.heard('shed.look', 1, null),
    { ...ctx.heard('shed.look', 2, null), changed: 'the user changed it' },
  ]);

  expect(actions).toStrictEqual([
    { operation: 'shed.look', became: 'done', times: 1 },
    { operation: 'shed.look', became: 'done', times: 1, why: 'the user changed it' },
  ]);
});
