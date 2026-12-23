import { expect, test } from 'bun:test';
import { startPasskeyHost } from '../test-utils/start-passkey-host.ts';

async function setupTest() {
  const host = await startPasskeyHost();
  const laptop = await host.signIn('Laptop');
  const passkey = await host.addPasskey(laptop);

  await host.call('devices.set-auto-lock', { afterMinutes: 5 }, laptop);

  return {
    ...host,
    laptop,
    passkey,
    input: (lockNumber: number) => host.device().recordInput(laptop, lockNumber),
    readLock: () => host.call('devices.read-lock', {}, laptop),
  };
}

test('it puts the lock off by the whole idle time', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(299_999);

  const given = await ctx.input(1);

  expect(given).toStrictEqual({ locksAtMs: ctx.clock.now() + 300_000 });
});

test('it refuses activity at expiry after a passive read and an earlier keyboard input', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(30_000);

  await ctx.input(1);

  ctx.clock.advance(299_999);

  await ctx.call('devices.list', {}, ctx.laptop);

  ctx.clock.advance(1);

  const late = await ctx.input(1);
  const lock = await ctx.readLock();

  expect({ late, isLocked: lock.isLocked }).toStrictEqual({ late: null, isLocked: true });
});

test('it refuses a stale activity update after a fresh unlock', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.lock', {}, ctx.laptop);
  await ctx.unlock(ctx.laptop, ctx.passkey.authenticator, 2);

  const stale = await ctx.input(1);

  expect(stale).toBeNull();
});

test('it stores an input at most once a minute', async () => {
  const ctx = await setupTest();

  for (let tens = 0; tens < 13; tens += 1) {
    ctx.clock.advance(10_000);

    await ctx.input(1);
  }

  const stored = await ctx.countEvents('devices.input-seen');

  expect(stored).toBe(2);
});

test('it still locks on time after a restart one second before the deadline', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(299_000);

  await ctx.restart();

  const before = await ctx.readLock();

  ctx.clock.advance(1000);

  const after = await ctx.readLock();

  expect([before.isLocked, after.isLocked]).toStrictEqual([false, true]);
});

test('it locks at most a minute early after a restart, and never late', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(60_000);

  await ctx.input(1);

  ctx.clock.advance(59_000);

  await ctx.input(1);

  const exact = await ctx.readLock();

  await ctx.restart();

  const restarted = await ctx.readLock();

  expect((exact.locksAtMs ?? 0) - (restarted.locksAtMs ?? 0)).toBe(59_000);
});

test('it takes an input of a browser that never locks itself, and changes nothing', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.set-auto-lock', { afterMinutes: null }, ctx.laptop);

  const given = await ctx.input(2);
  const ports = await ctx.readPorts(ctx.laptop);

  expect({ given, hasLock: ports.hasLock }).toStrictEqual({
    given: { locksAtMs: null },
    hasLock: false,
  });
});

test('it says that an open browser which locks itself has a lock', async () => {
  const ctx = await setupTest();
  const ports = await ctx.readPorts(ctx.laptop);

  expect(ports).toStrictEqual({ isLive: true, isOpen: true, hasLock: true });
});
