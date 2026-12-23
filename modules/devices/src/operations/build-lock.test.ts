import { expect, test } from 'bun:test';
import { startPasskeyHost } from '../test-utils/start-passkey-host.ts';

function setupTest() {
  return startPasskeyHost();
}

test('it locks the browser that asks, tells what a lock ends, and leaves another browser open', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const phone = await ctx.signIn('Phone');

  await ctx.addPasskey(laptop);

  const locked = await ctx.act('devices.lock', {}, laptop);
  const listed = await ctx.call('devices.list', {});

  expect({
    locked: locked.kind,
    locks: Object.fromEntries(listed.map((device) => [device.deviceName ?? '', device.lock])),
    lockedByHand: ctx.lockedByHand,
    phone: await ctx.readPorts(phone),
    laptop: await ctx.readPorts(laptop),
  }).toStrictEqual({
    locked: 'done',
    locks: { Laptop: 'by-user', Phone: 'open' },
    lockedByHand: [laptop],
    phone: { isLive: true, isOpen: true, hasLock: false },
    laptop: { isLive: true, isOpen: false, hasLock: true },
  });
});

test('it refuses while nixie has no passkey, which alone opens the browser again', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const refused = await ctx.act('devices.lock', {}, laptop);

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'no-passkey' },
    sentence: 'Only a passkey opens a locked browser, and nixie has none yet. Add one first.',
  });
});

test('it refuses a wall screen, which could never open again', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const screen = await ctx.signIn('Hallway', 'screen');

  await ctx.addPasskey(laptop);

  const refused = await ctx.act('devices.lock', {}, screen);

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'wrong-session' } });
});

test('it stays locked across a restart', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');

  await ctx.addPasskey(laptop);
  await ctx.call('devices.lock', {}, laptop);
  await ctx.restart();

  const lock = await ctx.call('devices.read-lock', {}, laptop);

  expect(lock).toStrictEqual({
    isLocked: true,
    lockNumber: 1,
    afterMinutes: null,
    locksAtMs: null,
    nowMs: ctx.clock.now(),
  });
});

test('it counts no request of a locked browser as use', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');

  await ctx.addPasskey(laptop);
  await ctx.call('devices.lock', {}, laptop);

  const lockedAtMs = ctx.clock.now();

  ctx.clock.advance(24 * 60 * 60_000);

  await ctx.checkCall(laptop);

  const listed = await ctx.call('devices.list', {});

  expect(listed.find((device) => device.sessionID === laptop)?.lastUsedAtMs).toBeLessThanOrEqual(
    lockedAtMs,
  );
});
