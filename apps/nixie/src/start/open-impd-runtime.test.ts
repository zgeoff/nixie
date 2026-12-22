import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFakeImp } from '@heynixie/sandbox-imp/test-utils';
import { createSecretScrub } from '@heynixie/secrets';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openImpdRuntime } from './open-impd-runtime.ts';

// An operator's settings for a test impd, whose token file holds the token impd takes.
async function setupTest() {
  const imp = await startFakeImp();

  const image = {
    name: 'nixie-model-guest',
    ref: `example.test/guest@sha256:${'a'.repeat(64)}`,
  };

  const folder = await mkdtemp(join(tmpdir(), 'nixie-impd-runtime-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const impdTokenPath = join(folder, 'impd.token');

  await writeFile(impdTokenPath, `${imp.token}\n`);

  // Each time limit that a call starts, which ends when a test says so.
  const limits: AbortController[] = [];

  const timeout = spyOn(AbortSignal, 'timeout').mockImplementation(() => {
    const limit = new AbortController();

    limits.push(limit);

    return limit.signal;
  });

  onTestFinished(() => {
    timeout.mockRestore();
  });

  return {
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
    open: () =>
      openImpdRuntime(
        { impdURL: imp.impd.url, impdTokenPath },
        { model: image, code: null },
        createSecretScrub(),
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

  // the test impd pulls no image, so its answer to the add is written here
  ctx.impd.fail('images/add', { status: 200, body: { json: {} } });

  const runtime = await late.connect(ctx.signal);

  expect({
    reason: late.reason,
    early: early.status === 'rejected' ? String(early.reason) : 'connected',
    networks: runtime.networks,
  }).toStrictEqual({
    reason: 'Service Unavailable',
    early: 'Error: Service Unavailable',
    networks: ['none', 'public'],
  });
});

test('it stops waiting for an image that impd never adds at the start, and waits for it once nixie runs', async () => {
  const ctx = await setupTest();

  ctx.impd.stall('images/add');

  const opening = ctx.open();

  await waitFor(() => {
    expect(ctx.countImageAdds()).toBe(1);
  });

  ctx.endLimits();

  const late = await opening;

  invariant('connect' in late, 'impd had not added the image at the start');

  const stop = new AbortController();

  const connecting = Promise.allSettled([late.connect(stop.signal)]);

  await waitFor(() => {
    expect(ctx.countImageAdds()).toBe(2);
  });

  ctx.endLimits();
  stop.abort(new Error('nixie stopped'));

  const [connected] = await connecting;

  expect({
    reason: late.reason,
    connected: connected.status === 'rejected' ? connected.reason : 'connected',
  }).toStrictEqual({
    reason: expect.stringContaining(
      `impd did not add the image nixie-model-guest from ${ctx.image.ref}`,
    ),
    connected: expect.objectContaining({ message: expect.stringContaining('nixie stopped') }),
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
  ctx.impd.fail('images/add', { status: 200, body: { json: {} } });

  const [stillRefused] = await Promise.allSettled([late.connect(ctx.signal)]);

  await ctx.writeToken(ctx.token);

  const [connected] = await Promise.allSettled([late.connect(ctx.signal)]);

  expect([refused.status, stillRefused.status, connected.status]).toStrictEqual([
    'rejected',
    'rejected',
    'fulfilled',
  ]);
});
