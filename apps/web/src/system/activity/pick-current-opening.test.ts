import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { pickCurrentOpening } from './pick-current-opening.ts';

type Result = OutputOf<'kernel.result'>['result'];

function setupTest() {
  return {
    buildAction: (kind: 'present' | 'private', result: Result): OutputOf<'kernel.result'> => ({
      result,
      input: kind === 'present' ? { kind, value: 'words' } : { kind },
      card: null,
    }),
  };
}

test.each<{ name: string; opened: Result; read: Result }>([
  {
    name: 'an ended action',
    opened: { kind: 'done', actionID: 'action-1', value: 'kale', isPrivate: true },
    read: { kind: 'failed', actionID: 'action-1', reason: 'private', isPrivate: true },
  },
  { name: 'an action that still runs', opened: null, read: null },
  {
    name: 'an action whose row is still behind',
    opened: { kind: 'done', actionID: 'action-1', value: 'kale', isPrivate: true },
    read: null,
  },
])('it keeps what you opened of $name', (row) => {
  const ctx = setupTest();
  const opened = ctx.buildAction('present', row.opened);

  expect(pickCurrentOpening(opened, ctx.buildAction('private', row.read))).toBe(opened);
});

test.each<{ name: string; opened: Result }>([
  { name: 'while it ran', opened: null },
  {
    name: 'while it waited for an answer',
    opened: { kind: 'asked', actionID: 'action-1', questionID: 'question-1', shortID: 'q1' },
  },
  {
    name: 'while nixie sent it',
    opened: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
  },
])('it drops what you opened of an ended action $name', (row) => {
  const ctx = setupTest();

  const picked = pickCurrentOpening(
    ctx.buildAction('present', row.opened),
    ctx.buildAction('private', {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'private',
      isPrivate: true,
    }),
  );

  expect(picked).toBeNull();
});

test('it gives nothing when you opened nothing', () => {
  const ctx = setupTest();

  expect(pickCurrentOpening(null, ctx.buildAction('private', null))).toBeNull();
});
