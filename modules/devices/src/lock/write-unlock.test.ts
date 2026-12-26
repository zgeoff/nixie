import { expect, test } from 'bun:test';
import { startPasskeyHost } from '../test-utils/start-passkey-host.ts';

async function setupTest() {
  const host = await startPasskeyHost();
  const laptop = await host.signIn('Laptop');
  const passkey = await host.addPasskey(laptop);

  return { ...host, laptop, passkey };
}

test('it opens only with a tap for the lock as it stands, and never locks itself unless you set it to', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.lock', {}, ctx.laptop);

  const opened = await ctx.unlock(ctx.laptop, ctx.passkey.authenticator, 1);

  expect(opened).toStrictEqual({
    kind: 'open',
    lock: {
      isLocked: false,
      lockNumber: 2,
      afterMinutes: null,
      locksAtMs: null,
      nowMs: ctx.clock.now(),
    },
  });
});

test('it refuses an unlock after a newer manual lock', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.lock', {}, ctx.laptop);

  const asked = await ctx.ask(ctx.laptop, { kind: 'unlock', lockNumber: 1 });
  const evidence = await ctx.passkey.authenticator.assert(asked);

  await ctx.call('devices.lock', {}, ctx.laptop);

  const refused = await ctx.device().unlock({ sessionID: ctx.laptop, lockNumber: 1, evidence });

  expect(refused).toMatchObject({
    kind: 'refused',
    why: 'newer-lock',
    lock: { isLocked: true, lockNumber: 2 },
  });
});

test('it stays locked when a lock is pressed while its tap is being checked', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.lock', {}, ctx.laptop);

  const asked = await ctx.ask(ctx.laptop, { kind: 'unlock', lockNumber: 1 });
  const evidence = await ctx.passkey.authenticator.assert(asked);

  const unlocking = ctx.device().unlock({ sessionID: ctx.laptop, lockNumber: 1, evidence });

  await ctx.call('devices.lock', {}, ctx.laptop);

  await unlocking;

  const lock = await ctx.call('devices.read-lock', {}, ctx.laptop);

  expect(lock.isLocked).toBeTrue();
});

test('it answers a second unlock of the same lock with the lock as it is', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.lock', {}, ctx.laptop);

  const asked = await ctx.ask(ctx.laptop, { kind: 'unlock', lockNumber: 1 });
  const evidence = await ctx.passkey.authenticator.assert(asked);

  const request = { sessionID: ctx.laptop, lockNumber: 1, evidence };

  await ctx.device().unlock(request);

  const second = await ctx.device().unlock(request);

  expect(second).toMatchObject({
    kind: 'refused',
    why: 'newer-lock',
    lock: { isLocked: false, lockNumber: 2 },
  });
});

test('it refuses a tap that was asked for before the lock fell', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.set-auto-lock', { afterMinutes: 1 }, ctx.laptop);

  const asked = await ctx.ask(ctx.laptop, { kind: 'unlock', lockNumber: 1 });
  const evidence = await ctx.passkey.authenticator.assert(asked);

  ctx.clock.advance(60_000);

  const refused = await ctx.device().unlock({ sessionID: ctx.laptop, lockNumber: 1, evidence });

  expect(refused).toStrictEqual({ kind: 'refused', why: 'unknown-challenge' });
});

test('it refuses a tap that another browser gave for a lock of the same number', async () => {
  const ctx = await setupTest();
  const phone = await ctx.signIn('Phone');

  await ctx.call('devices.lock', {}, ctx.laptop);
  await ctx.call('devices.lock', {}, phone);

  const asked = await ctx.ask(ctx.laptop, { kind: 'unlock', lockNumber: 1 });
  const evidence = await ctx.passkey.authenticator.assert(asked);
  const refused = await ctx.device().unlock({ sessionID: phone, lockNumber: 1, evidence });

  expect(refused).toStrictEqual({ kind: 'refused', why: 'unknown-challenge' });
});

test('it opens nothing for a tap that was asked for an act', async () => {
  const ctx = await setupTest();

  const purpose = { kind: 'act', operation: 'garden.sow', inputDigest: 'digest' } as const;

  await ctx.call('devices.lock', {}, ctx.laptop);

  const asked = await ctx.ask(ctx.laptop, purpose);
  const evidence = await ctx.passkey.authenticator.assert(asked);
  const refused = await ctx.device().unlock({ sessionID: ctx.laptop, lockNumber: 1, evidence });

  expect(refused).toStrictEqual({ kind: 'refused', why: 'other-purpose' });
});

test('it lets a locked browser sign out, and then opens it for no unlock on its way', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.lock', {}, ctx.laptop);

  const asked = await ctx.ask(ctx.laptop, { kind: 'unlock', lockNumber: 1 });
  const evidence = await ctx.passkey.authenticator.assert(asked);
  const signedOut = await ctx.act('devices.sign-out', {}, ctx.laptop);
  const refused = await ctx.device().unlock({ sessionID: ctx.laptop, lockNumber: 1, evidence });

  expect({ signedOut: signedOut.kind, refused: refused.kind }).toStrictEqual({
    signedOut: 'done',
    refused: 'refused',
  });
});

test('it opens a browser that locked itself, and counts its idle time from then', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.set-auto-lock', { afterMinutes: 1 }, ctx.laptop);

  ctx.clock.advance(60_000);

  const opened = await ctx.unlock(ctx.laptop, ctx.passkey.authenticator, 1);

  expect(opened).toMatchObject({
    kind: 'open',
    lock: { isLocked: false, lockNumber: 2, locksAtMs: ctx.clock.now() + 60_000 },
  });
});
