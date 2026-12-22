import { expect, onTestFinished, test } from 'bun:test';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { seedPasskey } from '../test-utils/seed-passkey';
import { startTestAPI } from '../test-utils/start-test-api';
import { watchClientLock } from './watch-client-lock';

async function setupTest() {
  const api = await startTestAPI();
  const laptop = await createDeviceSession(api.context, 'Laptop');
  const key = await seedPasskey(api.context, { caller: laptop.caller });

  const client = buildTestClient(api.url, laptop.token, key.origin);
  const sessions = client.sessions;

  const readAssertion = async (generation: number, idleMs?: number | null) => {
    const options = await sessions.lockChallenge({
      generation,
      ...(idleMs === undefined ? {} : { idleMs }),
    });

    return key.authenticator.assert(options, { origin: key.origin });
  };

  return { ...api, laptop, client, sessions, readAssertion };
}

test('it keeps watching a replacement stream after the earlier cleanup runs twice', async () => {
  const ctx = await setupTest();

  const closed: string[] = [];

  const first = await watchClientLock(ctx.context, ctx.laptop.sessionID, () => {
    closed.push('first');
  });

  first();

  const second = await watchClientLock(ctx.context, ctx.laptop.sessionID, () => {
    closed.push('second');
  });

  onTestFinished(second);
  first();

  await ctx.sessions.lock({});

  expect(closed).toStrictEqual(['second']);
});

test('it closes a private stream at the idle deadline', async () => {
  const ctx = await setupTest();
  const assertion = await ctx.readAssertion(0, 60_000);

  await ctx.sessions.configureLock({ generation: 0, idleMs: 60_000, assertion });

  const stream = await ctx.client.live.follow({});

  await stream.next();

  ctx.clock.advance(60_000);

  const end = await stream.next();

  expect(end.done).toBe(true);
});

test('it refuses a stale activity update after a fresh unlock', async () => {
  const ctx = await setupTest();
  const lock = await ctx.sessions.lock({});
  const assertion = await ctx.readAssertion(lock.generation);

  await ctx.sessions.unlock({ generation: lock.generation, assertion });

  const refused = ctx.sessions.activity({ generation: 0 });

  await Promise.allSettled([refused]);

  await expect(refused).rejects.toMatchObject({ code: 'LOCK_CHANGED' });
});

test('it refuses a locked passkey assertion on another session with the same generation', async () => {
  const ctx = await setupTest();
  const other = await createDeviceSession(ctx.context, 'Phone');

  const phone = buildTestClient(ctx.url, other.token);

  await ctx.sessions.lock({});

  const lock = await phone.sessions.lock({});
  const assertion = await ctx.readAssertion(lock.generation);

  const refused = phone.sessions.unlock({ generation: lock.generation, assertion });

  await Promise.allSettled([refused]);

  await expect(refused).rejects.toMatchObject({
    code: 'PASSKEY_FAILED',
  });
});

test('it refuses private reads on the locked session and leaves another session open', async () => {
  const ctx = await setupTest();
  const second = await createDeviceSession(ctx.context, 'Phone');

  const phone = buildTestClient(ctx.url, second.token);

  await ctx.sessions.lock({});

  const result = await Promise.allSettled([ctx.sessions.list(), phone.sessions.list()]);

  expect(result.map((item) => item.status)).toStrictEqual(['rejected', 'fulfilled']);
});

test('it opens only with a fresh passkey for the current lock and leaves automatic locking off', async () => {
  const ctx = await setupTest();
  const lock = await ctx.sessions.lock({});
  const assertion = await ctx.readAssertion(lock.generation);
  const state = await ctx.sessions.unlock({ generation: lock.generation, assertion });

  expect(state).toStrictEqual({
    sessionID: ctx.laptop.sessionID,
    generation: 2,
    locked: false,
    idleMs: null,
    idleUntilMs: null,
    serverNowMs: ctx.clock.now(),
    hasPasskey: true,
  });
});

test('it refuses an unlock after a newer manual lock', async () => {
  const ctx = await setupTest();
  const lock = await ctx.sessions.lock({});
  const assertion = await ctx.readAssertion(lock.generation);

  await ctx.sessions.lock({});

  const refused = ctx.sessions.unlock({ generation: lock.generation, assertion });

  await Promise.allSettled([refused]);

  await expect(refused).rejects.toMatchObject({
    code: 'LOCK_CHANGED',
  });
});

test('it refuses activity at expiry after a passive read and an earlier keyboard input', async () => {
  const ctx = await setupTest();
  const assertion = await ctx.readAssertion(0, 300_000);

  const enabled = await ctx.sessions.configureLock({
    generation: 0,
    idleMs: 300_000,
    assertion,
  });

  const generation = enabled.generation;

  ctx.clock.advance(30_000);

  await ctx.sessions.activity({ generation });

  ctx.clock.advance(299_999);

  await ctx.sessions.list();

  ctx.clock.advance(1);

  const refused = ctx.sessions.activity({ generation });

  await Promise.allSettled([refused]);

  await expect(refused).rejects.toMatchObject({ code: 'LOCK_CHANGED' });

  const state = await ctx.sessions.lockState();

  expect(state.locked).toBe(true);
});

test('it refuses a passkey confirmation for a different idle duration', async () => {
  const ctx = await setupTest();
  const assertion = await ctx.readAssertion(0, 300_000);

  const refused = ctx.sessions.configureLock({ generation: 0, idleMs: 600_000, assertion });

  await Promise.allSettled([refused]);

  await expect(refused).rejects.toMatchObject({ code: 'PASSKEY_FAILED' });
});

test('it lets a locked client sign out and refuses a pending unlock', async () => {
  const ctx = await setupTest();
  const lock = await ctx.sessions.lock({});
  const assertion = await ctx.readAssertion(lock.generation);

  await ctx.sessions.signOut({});

  const refused = ctx.sessions.unlock({ generation: lock.generation, assertion });

  await Promise.allSettled([refused]);

  await expect(refused).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
  });
});
