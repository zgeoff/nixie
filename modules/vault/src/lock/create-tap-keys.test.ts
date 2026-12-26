import { expect, test } from 'bun:test';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { createTapKeys } from './create-tap-keys.ts';

function setupTest() {
  return { keys: createTapKeys(() => 1000), actionID: toTagged<ActionID>('action-1') };
}

test('it leaves a key that an action already found whole when the key is dropped', () => {
  const ctx = setupTest();

  const given = new Uint8Array(32).fill(7);

  ctx.keys.hold({ lockID: 'lock-1', passkeyID: 'fern', key: given }, ctx.actionID);

  const found = ctx.keys.findKey(ctx.actionID, 'lock-1');

  ctx.keys.dropLock('lock-1');

  expect({
    found: found?.key,
    held: given,
    again: ctx.keys.findKey(ctx.actionID, 'lock-1'),
  }).toStrictEqual({
    found: new Uint8Array(32).fill(7),
    held: new Uint8Array(32),
    again: null,
  });
});
