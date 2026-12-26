import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

  const mounted = {
    readText: (path: string) => readFile(path, 'utf8'),
    secrets: new Set<string>(),
  };

  return {
    countImageAdds: () =>
      imp.impd.calls.filter((call) => call.procedure.replace('/', '.') === 'images.add').length,
    impd: imp.impd,
    token: imp.token,
    image,
    signal: new AbortController().signal,
    writeToken: (token: string) => writeFile(impdTokenPath, token),
    mounted,
    open: () =>
      openImpdRuntime(
        { impdURL: imp.impd.url, impdTokenPath },
        { model: image, code: null, computer: null, render: null },
        mounted,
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

test('it opens on an impd that refuses its image, and only the take of that image fails', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('images/add', { code: 'BAD_REQUEST', status: 400, message: 'manifest unknown' });

  const runtime = await ctx.open();

  invariant('takeImage' in runtime, 'impd was serving at the start');

  const taking = runtime.takeImage(ctx.image.name, ctx.signal);

  await expect(taking).rejects.toThrow(
    `impd did not add the image nixie-model-guest from ${ctx.image.ref}: manifest unknown`,
  );
});

test('it stops waiting for an image once nixie stops', async () => {
  const ctx = await setupTest();

  ctx.impd.stall('images/add');

  const runtime = await ctx.open();

  invariant('takeImage' in runtime, 'impd was serving at the start');

  const stop = new AbortController();

  const taking = Promise.allSettled([runtime.takeImage(ctx.image.name, stop.signal)]);

  await waitFor(() => {
    expect(ctx.countImageAdds()).toBe(1);
  });

  stop.abort(new Error('nixie stopped'));

  const [taken] = await taking;

  expect(taken).toStrictEqual({
    status: 'rejected',
    reason: expect.objectContaining({ message: expect.stringContaining('nixie stopped') }),
  });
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

test('it adds each token it reads to the secrets that the secrets service scrubs', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('system/info', { status: 503, body: {} });

  const late = await ctx.open();

  invariant('connect' in late, 'impd was not serving at the start');

  await ctx.writeToken('another-garden-token');
  await Promise.allSettled([late.connect(ctx.signal)]);

  expect([...ctx.mounted.secrets]).toStrictEqual([ctx.token, 'another-garden-token']);
});
