import { expect, test } from 'bun:test';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { collectUnheardCalls } from './collect-unheard-calls.ts';

test.each([
  ['done', null, 'done', {}],
  ['rejected', null, 'rejected', {}],
  ['done', 'done', 'done', {}],
  ['sent', 'done', 'sent', {}],
  ['failed', null, 'failed', { why: expect.stringContaining('Check before you do it again') }],
  ['sent', 'failed', 'failed', { why: expect.stringContaining('Check before you do it again') }],
  [
    'sent',
    'abandoned',
    'withdrawn',
    { why: expect.stringContaining('Check before you do it again') },
  ],
  ['sent', 'unknown', 'unknown', { why: expect.stringContaining('Check before you do it again') }],
] as const)(
  'it says what became of an action that is %s with a send that is %s',
  (state, sendState, kind, why) => {
    const calls = collectUnheardCalls(
      [{ id: toTagged<ActionID>('action-1'), operation: 'shed.post', state, sendState }],
      new Set(),
    );

    expect(calls).toStrictEqual([
      { operation: 'shed.post', kind, ...why, actionID: 'action-1', sources: [] },
    ]);
  },
);

test('it leaves out what the script heard, and what a stop revoked', () => {
  const calls = collectUnheardCalls(
    [
      {
        id: toTagged<ActionID>('action-1'),
        operation: 'shed.look',
        state: 'done',
        sendState: null,
      },
      {
        id: toTagged<ActionID>('action-2'),
        operation: 'shed.look',
        state: 'revoked',
        sendState: null,
      },
    ],
    new Set(['action-1']),
  );

  expect(calls).toStrictEqual([]);
});
