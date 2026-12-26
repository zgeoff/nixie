import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startPasskeyHost } from '../test-utils/start-passkey-host.ts';

async function setupTest() {
  const host = await startPasskeyHost();
  const laptop = await host.signIn('Laptop');

  await host.addPasskey(laptop);

  return {
    ...host,
    laptop,

    // Waits as an open feed does, and keeps what the wait answered.
    startWait: (until: 'ended' | 'locked') => {
      const answered: string[] = [];

      const wait = async () => {
        const end = await host
          .device()
          .waitForClose({ sessionID: laptop, until, signal: new AbortController().signal });

        answered.push(end);
      };

      void wait();

      return answered;
    },
  };
}

test('it answers a wait for a lock when one is pressed, and a wait for the end only at a sign-out', async () => {
  const ctx = await setupTest();

  const locked = ctx.startWait('locked');
  const ended = ctx.startWait('ended');

  await ctx.call('devices.lock', {}, ctx.laptop);

  await waitFor(() => {
    expect(locked).toStrictEqual(['locked']);
  });

  const endedByLock = [...ended];

  await ctx.call('devices.sign-out', {}, ctx.laptop);

  await waitFor(() => {
    expect(ended).toStrictEqual(['ended']);
  });

  expect(endedByLock).toStrictEqual([]);
});

test('it answers when the idle time passes, also one that was set while it waited', async () => {
  const ctx = await setupTest();

  const answered = ctx.startWait('locked');

  await ctx.call('devices.set-auto-lock', { afterMinutes: 1 }, ctx.laptop);

  ctx.clock.advance(59_999);

  await ctx.call('devices.list', {});

  const before = [...answered];

  await waitFor(() => {
    ctx.clock.advance(1);

    expect(answered).toStrictEqual(['locked']);
  });

  expect(before).toStrictEqual([]);
});

test('it waits on after an input put the deadline off', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.set-auto-lock', { afterMinutes: 1 }, ctx.laptop);

  const answered = ctx.startWait('locked');

  ctx.clock.advance(30_000);

  await ctx.device().recordInput(ctx.laptop, 1);

  ctx.clock.advance(30_000);

  await ctx.call('devices.list', {});

  const atFirstDeadline = [...answered];

  await waitFor(() => {
    ctx.clock.advance(30_000);

    expect(answered).toStrictEqual(['locked']);
  });

  expect(atFirstDeadline).toStrictEqual([]);
});

test('#findClose tells of an idle lock at its deadline, and not before', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.set-auto-lock', { afterMinutes: 1 }, ctx.laptop);

  ctx.startWait('locked');

  await ctx.call('devices.list', {});

  ctx.clock.advance(59_999);

  const before = ctx.device().findClose(ctx.laptop);

  ctx.clock.advance(1);

  const atDeadline = ctx.device().findClose(ctx.laptop);

  expect({ before, atDeadline }).toStrictEqual({ before: null, atDeadline: 'locked' });
});

test('it tells of a lock while #findClose still finds it', async () => {
  const ctx = await setupTest();

  const found: (string | null)[] = [];

  const waiting = ctx.device().waitForClose({
    sessionID: ctx.laptop,
    until: 'locked',
    signal: new AbortController().signal,
    onClose: (close) => {
      found.push(close, ctx.device().findClose(ctx.laptop));
    },
  });

  await ctx.call('devices.lock', {}, ctx.laptop);

  await waiting;

  expect(found).toStrictEqual(['locked', 'locked']);
});

type Ctx = Awaited<ReturnType<typeof setupTest>>;

test.each([
  {
    title: 'by hand',
    lock: async (ctx: Ctx) => {
      await ctx.call('devices.lock', {}, ctx.laptop);
    },
  },
  {
    title: 'by itself',
    lock: (ctx: Ctx) => {
      ctx.clock.advance(60_000);

      return Promise.resolve();
    },
  },
])('it answers at once for a browser that was locked $title', async (row) => {
  const ctx = await setupTest();

  await ctx.call('devices.set-auto-lock', { afterMinutes: 1 }, ctx.laptop);
  await row.lock(ctx);

  const answered = ctx.startWait('locked');

  await waitFor(() => {
    expect(answered).toStrictEqual(['locked']);
  });
});
