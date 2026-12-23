import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHostImpd } from '@heynixie/sandbox-imp/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openImpdRuntime } from './open-impd-runtime.ts';

// An operator's settings for a test impd, whose token file holds the token impd takes.
async function setupTest() {
  const imp = await startHostImpd();

  const image = {
    name: 'nixie-model-guest',
    ref: `example.test/guest@sha256:${'a'.repeat(64)}`,
  };

  const folder = await mkdtemp(join(tmpdir(), 'nixie-impd-runtime-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const impdTokenPath = join(folder, 'impd.token');

  await writeFile(impdTokenPath, `${imp.token}\n`);

  const mountedSecrets = new Set<string>();

  // Each time limit that a call starts, which ends when a test says so.
  const limits: AbortController[] = [];
  const limitsMs: number[] = [];

  const timeout = spyOn(AbortSignal, 'timeout').mockImplementation((limitMs) => {
    const limit = new AbortController();

    limits.push(limit);
    limitsMs.push(limitMs);

    return limit.signal;
  });

  onTestFinished(() => {
    timeout.mockRestore();
  });

  return {
    limitsMs,
    endLimits: () => {
      for (const limit of limits) {
        limit.abort(new DOMException('it took too long', 'TimeoutError'));
      }
    },
    countImageAdds: () =>
      imp.impd.calls.filter((call) => call.procedure.replace('/', '.') === 'images.add').length,
    impd: imp.impd,
    token: imp.token,
    image,
    signal: new AbortController().signal,
    writeToken: (token: string) => writeFile(impdTokenPath, token),
    mountedSecrets,
    open: () =>
      openImpdRuntime(
        { impdURL: imp.impd.url, impdTokenPath },
        { model: image, code: null },
        mountedSecrets,
      ),
  };
}

test('it is a late runtime while impd is not serving, and connects once impd serves', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('system/info', { status: 503, body: {} });

  const late = await ctx.open();

  invariant('connect' in late, 'impd was not serving at the start');

  const [early] = await Promise.allSettled([late.connect(ctx.signal)]);

  ctx.impd.clearFaults();
  ctx.impd.stubImage(ctx.image.ref, { digest: `sha256:${'a'.repeat(64)}` });

  const runtime = await late.connect(ctx.signal);

  expect({
    reason: late.reason,
    early,
    networks: runtime.networks,
  }).toStrictEqual({
    reason: 'Service Unavailable',
    early: {
      status: 'rejected',
      reason: expect.objectContaining({ name: 'Error', message: 'Service Unavailable' }),
    },
    networks: ['none', 'public'],
  });
});

test('it stops waiting for an image that impd never adds after 30 s at the start, and after an hour once nixie runs', async () => {
  const ctx = await setupTest();

  ctx.impd.stall('images/add');

  const opening = ctx.open();

  await waitFor(() => {
    expect(ctx.countImageAdds()).toBe(1);
  });

  ctx.endLimits();

  const late = await opening;

  invariant('connect' in late, 'impd had not added the image at the start');

  const connecting = Promise.allSettled([late.connect(ctx.signal)]);

  await waitFor(() => {
    expect(ctx.countImageAdds()).toBe(2);
  });

  ctx.endLimits();

  const [connected] = await connecting;

  const notAdded = `impd did not add the image nixie-model-guest from ${ctx.image.ref}: it took too long`;

  // Each open asks what impd offers and what it holds, 5 s each, before it adds the image.
  expect({
    reason: late.reason,
    connected: connected.status === 'rejected' ? String(connected.reason) : 'connected',
    limitsMs: ctx.limitsMs,
  }).toStrictEqual({
    reason: notAdded,
    connected: `Error: ${notAdded}`,
    limitsMs: [5000, 5000, 30_000, 5000, 5000, 3_600_000],
  });
});

test('it stops waiting for an image once nixie stops', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('system/info', { status: 503, body: {} });

  const late = await ctx.open();

  invariant('connect' in late, 'impd was not serving at the start');

  ctx.impd.clearFaults();
  ctx.impd.stall('images/add');

  const stop = new AbortController();

  const connecting = Promise.allSettled([late.connect(stop.signal)]);

  await waitFor(() => {
    expect(ctx.countImageAdds()).toBe(1);
  });

  stop.abort(new Error('nixie stopped'));

  const [connected] = await connecting;

  expect(connected).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('nixie stopped') },
  });
});

test('it refuses an image that impd refuses, at the start and when impd serves only later', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('system/info', { status: 503, body: {} });

  const late = await ctx.open();

  invariant('connect' in late, 'impd was not serving at the start');

  ctx.impd.clearFaults();
  ctx.impd.fail('images/add', { code: 'BAD_REQUEST', status: 400, message: 'manifest unknown' });

  const settled = await Promise.allSettled([late.connect(ctx.signal), ctx.open()]);

  const reason = `Error: impd did not add the image nixie-model-guest from ${ctx.image.ref}: manifest unknown`;

  expect(
    settled.map((opened) => (opened.status === 'rejected' ? String(opened.reason) : 'opened')),
  ).toStrictEqual([reason, reason]);
});

test.each([
  {
    title: 'egress enforcement',
    lacks: { egress: { isEnforced: false }, features: { backupOptOut: true } },
    reason: 'impd does not report egress.isEnforced as true',
  },
  {
    title: 'the backup opt-out',
    lacks: { egress: { isEnforced: true }, features: { backupOptOut: false } },
    reason: 'impd does not offer features.backupOptOut',
  },
])('it refuses an impd that serves only later and lacks $title', async (row) => {
  const ctx = await setupTest();
  const info = await ctx.impd.client.system.info();

  ctx.impd.fail('system/info', { status: 503, body: {} });

  const late = await ctx.open();

  invariant('connect' in late, 'impd was not serving at the start');

  ctx.impd.clearFaults();
  ctx.impd.fail('system/info', { status: 200, body: { json: { ...info, ...row.lacks } } });

  await expect(late.connect(ctx.signal)).rejects.toThrow(row.reason);
});

test('it refuses a token that impd refuses, and reads the file again at the next try', async () => {
  const ctx = await setupTest();

  await ctx.writeToken('another-garden-token');

  const [refused] = await Promise.allSettled([ctx.open()]);

  ctx.impd.fail('system/info', { status: 503, body: {} });

  const late = await ctx.open();

  invariant('connect' in late, 'impd was not serving at the start');

  ctx.impd.clearFaults();
  ctx.impd.stubImage(ctx.image.ref, { digest: `sha256:${'a'.repeat(64)}` });

  const [stillRefused] = await Promise.allSettled([late.connect(ctx.signal)]);

  await ctx.writeToken(ctx.token);

  const [connected] = await Promise.allSettled([late.connect(ctx.signal)]);

  expect([refused.status, stillRefused.status, connected.status]).toStrictEqual([
    'rejected',
    'rejected',
    'fulfilled',
  ]);
});

test('it adds each token it reads to the secrets that the vault scrubs', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('system/info', { status: 503, body: {} });

  const late = await ctx.open();

  invariant('connect' in late, 'impd was not serving at the start');

  await ctx.writeToken('another-garden-token');
  await Promise.allSettled([late.connect(ctx.signal)]);

  expect([...ctx.mountedSecrets]).toStrictEqual([ctx.token, 'another-garden-token']);
});
