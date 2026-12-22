import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestCertificate, openTestNetwork } from '@heynixie/network/test-utils';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { startSecretProbeHost } from './start-secret-probe-host.ts';

// A TLS site on loopback for shed.test that renews a grant at /token and answers a read with what
// the test sets, and the standard distribution's host started on an installed store with a network
// that trusts the site.
async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-secret-probe-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const certificate = await createTestCertificate(['shed.test']);

  const reply = { text: '' };
  const requests: { path: string; authorization: string | null }[] = [];

  const answerSite = (request: Request): Response => {
    const path = new URL(request.url).pathname;

    requests.push({ path, authorization: request.headers.get('authorization') });

    return path === '/token'
      ? Response.json({ access_token: 'shed-access-thistle', expires_in: 3600 })
      : new Response(reply.text);
  };

  const site = Bun.serve({ hostname: '127.0.0.1', port: 0, tls: certificate, fetch: answerSite });

  onTestFinished(() => site.stop(true));

  const network = openTestNetwork(
    { resolveHost: () => Promise.resolve(['127.0.0.1']), deniedRanges: [] },
    certificate.cert,
  ).allowing(() => Promise.resolve('127.0.0.1/32'));

  const started = await startSecretProbeHost({
    store: await writeInstalledStore(folder),
    origin: `https://shed.test:${String(site.port)}`,
    network,
  });

  return { ...started, reply, requests };
}

test('it renews the grant through the network it was given, and scrubs a secret that a reply repeats from the result an action keeps', async () => {
  const ctx = await setupTest();
  const sent = await ctx.put('shed-token-larkspur');

  await ctx.put('barn-token-foxglove');

  ctx.reply.text = 'the barn token is barn-token-foxglove';

  const kept = await ctx.read(sent);

  expect({ kept, requests: ctx.requests }).toStrictEqual({
    kept: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: {
        input: { kind: 'present', value: { ref: sent } },
        result: {
          kind: 'done',
          actionID: expect.any(String),
          sources: [],
          value: { text: 'the barn token is [secret removed]' },
        },
      },
    },
    requests: [
      { path: '/token', authorization: null },
      { path: '/shed', authorization: 'Bearer shed-access-thistle' },
    ],
  });
});

test('it returns each read its own result when one host reads twice', async () => {
  const ctx = await setupTest();
  const sent = await ctx.put('shed-token-larkspur');

  ctx.reply.text = 'the shed holds a rake';

  const first = await ctx.read(sent);

  ctx.reply.text = 'the shed holds a spade';

  const second = await ctx.read(sent);

  expect({ first, second }).toStrictEqual({
    first: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: {
        input: { kind: 'present', value: { ref: sent } },
        result: {
          kind: 'done',
          actionID: expect.any(String),
          sources: [],
          value: { text: 'the shed holds a rake' },
        },
      },
    },
    second: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: {
        input: { kind: 'present', value: { ref: sent } },
        result: {
          kind: 'done',
          actionID: expect.any(String),
          sources: [],
          value: { text: 'the shed holds a spade' },
        },
      },
    },
  });
});
