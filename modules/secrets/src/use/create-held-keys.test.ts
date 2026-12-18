import { expect, test } from 'bun:test';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { createLockKey } from '../test-utils/create-lock-key.ts';
import { createHeldKeys } from './create-held-keys.ts';
import { toSecretKey } from './to-secret-key.ts';

async function setupTest() {
  const clock = manualClock(0);

  const key = await createLockKey();

  const owner = { feature: 'till', type: 'card' };

  return {
    clock,
    key,
    keys: createHeldKeys(clock),
    tap: { actionID: 'a-1', owner, ref: 'c-1', key },
    secretKey: toSecretKey(owner, 'c-1'),
  };
}

test('it gives an approved key once', async () => {
  const ctx = await setupTest();

  ctx.keys.hold(ctx.tap, Promise.resolve(true));

  const first = await ctx.keys.take('a-1', ctx.secretKey);
  const second = await ctx.keys.take('a-1', ctx.secretKey);

  expect([first, second]).toStrictEqual([ctx.key, null]);
});

test('it gives nothing for an answer that did not approve the action', async () => {
  const ctx = await setupTest();

  ctx.keys.hold(ctx.tap, Promise.resolve(false));

  const taken = await ctx.keys.take('a-1', ctx.secretKey);

  expect(taken).toBeNull();
});

test('it makes an attempt wait for the answer its key came with', async () => {
  const ctx = await setupTest();

  const answer = Promise.withResolvers<boolean>();

  ctx.keys.hold(ctx.tap, answer.promise);

  const taking = ctx.keys.take('a-1', ctx.secretKey);

  answer.resolve(false);

  const taken = await taking;

  expect(taken).toBeNull();
});

test.each([
  { name: 'another secret', actionID: 'a-1', ref: 'c-2' },
  { name: 'another action', actionID: 'a-2', ref: 'c-1' },
])('it gives nothing for $name', async (row) => {
  const ctx = await setupTest();

  ctx.keys.hold(ctx.tap, Promise.resolve(true));

  const taken = await ctx.keys.take(row.actionID, toSecretKey(ctx.tap.owner, row.ref));

  expect(taken).toBeNull();
});

test('it drops a key that no attempt took within two minutes', async () => {
  const ctx = await setupTest();

  ctx.keys.hold(ctx.tap, Promise.resolve(true));
  ctx.clock.advance(120_000);

  await waitForQuiet();

  const taken = await ctx.keys.take('a-1', ctx.secretKey);

  expect(taken).toBeNull();
});
