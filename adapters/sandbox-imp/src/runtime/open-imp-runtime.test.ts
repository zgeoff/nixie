import { expect, test } from 'bun:test';
import { TEST_TOKEN } from '@impz/testing';
import { buildImpPort } from '../port/build-imp-port.ts';
import type { ImpConnection } from '../port/build-imp-port.ts';
import { startHostImpd } from '../test-utils/start-host-impd.ts';
import { openImpRuntime } from './open-imp-runtime.ts';

async function setupTest() {
  const imp = await startHostImpd();

  const image = { name: 'nixie-guest', ref: `example.test/guest@sha256:${'a'.repeat(64)}` };

  // The port as nixie has it, whose image calls reach impd too.
  const port = buildImpPort({ url: imp.impd.url, token: TEST_TOKEN });

  return {
    impd: imp.impd,
    port,
    image,

    // another test impd, for a test that needs one set up otherwise
    startImpd: startHostImpd,
    portOf: (connection: Partial<ImpConnection>) =>
      buildImpPort({ url: imp.impd.url, token: TEST_TOKEN, ...connection }),
  };
}

test('it opens the runtime on an impd that answers', async () => {
  const ctx = await setupTest();
  const opened = await openImpRuntime({ port: ctx.port, images: [] });

  expect(opened).toStrictEqual({
    kind: 'open',
    runtime: expect.objectContaining({ networks: ['none', 'public'] }),
  });
});

test('it says impd is down when nothing listens at its address', async () => {
  const ctx = await setupTest();

  const port = ctx.portOf({ url: 'http://127.0.0.1:9' });

  const opened = await openImpRuntime({ port, images: [] });

  expect(opened).toStrictEqual({ kind: 'down', reason: expect.stringContaining('ECONNREFUSED') });
});

test.each([
  { title: 'the first call', procedure: 'system/info', reason: 'Service Unavailable' },
  { title: 'the read of its images', procedure: 'images/list', reason: 'Service Unavailable' },
  {
    title: 'an image add',
    procedure: 'images/add',
    reason: `impd did not add the image nixie-guest from example.test/guest@sha256:${'a'.repeat(64)}: Service Unavailable`,
  },
])('it says impd is down when impd answers $title with a 503', async (row) => {
  const ctx = await setupTest();

  ctx.impd.fail(row.procedure, { status: 503, body: {} });

  const opened = await openImpRuntime({ port: ctx.port, images: [ctx.image] });

  expect(opened).toStrictEqual({ kind: 'down', reason: row.reason });
});

test.each([
  { code: 'ECONNRESET', kind: 'down' },
  { code: 'EAI_AGAIN', kind: 'down' },
  { code: 'ERR_TLS_CERT_ALTNAME_INVALID', kind: 'refused' },
])('it takes a connection that fails with $code as $kind', async (row) => {
  const ctx = await setupTest();

  const [opened] = await Promise.allSettled([
    openImpRuntime({
      images: [],
      port: {
        ...ctx.port,
        readFeatures: () =>
          Promise.reject(Object.assign(new TypeError('fetch failed'), { code: row.code })),
      },
    }),
  ]);

  const kind = opened.status === 'fulfilled' ? opened.value.kind : 'refused';

  expect(kind).toBe(row.kind);
});

test('it says impd is down when a call takes longer than its limit', async () => {
  const ctx = await setupTest();

  const opened = await openImpRuntime({
    images: [],
    port: {
      ...ctx.port,
      readFeatures: () => Promise.reject(new DOMException('it took too long', 'TimeoutError')),
    },
  });

  expect(opened).toStrictEqual({ kind: 'down', reason: 'impd did not answer in time' });
});

test('it gives up its call when the signal aborts', async () => {
  const ctx = await setupTest();

  const stop = new AbortController();

  ctx.impd.stall('system/info');

  const opening = openImpRuntime({ port: ctx.port, images: [], signal: stop.signal });

  stop.abort(new Error('nixie stopped'));

  await expect(opening).rejects.toThrow('nixie stopped');
});

test('it refuses a token that impd refuses', async () => {
  const ctx = await setupTest();

  const port = ctx.portOf({ token: 'another-garden-token' });

  await expect(openImpRuntime({ port, images: [] })).rejects.toThrow();
});

test('it refuses an image that impd refuses, naming its reference', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('images/add', { code: 'BAD_REQUEST', status: 400, message: 'manifest unknown' });

  await expect(openImpRuntime({ port: ctx.port, images: [ctx.image] })).rejects.toThrow(
    `impd did not add the image nixie-guest from ${ctx.image.ref}: manifest unknown`,
  );
});

test('it refuses an impd that enforces no egress', async () => {
  const ctx = await setupTest();
  const imp = await ctx.startImpd({ isEgressEnforced: false });

  const opening = openImpRuntime({ port: imp.port, images: [] });

  await expect(opening).rejects.toThrow('impd does not report egress.isEnforced as true');
});
