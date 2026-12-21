import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestCertificate, openTestNetwork } from '@heynixie/network/test-utils';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { startSecretProbeHost } from './start-secret-probe-host.ts';

// A TLS site on loopback for shed.test that answers with what the test sets, and the standard
// distribution's host started on an installed store with a network that trusts the site.
async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-secret-probe-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const certificate = await createTestCertificate(['shed.test']);

  const reply = { text: '' };
  const authorizations: (string | null)[] = [];

  const answerSite = (request: Request): Response => {
    authorizations.push(request.headers.get('authorization'));

    return new Response(reply.text);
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

  return { ...started, reply, authorizations };
}

test('it scrubs a secret that a reply repeats from the result an action keeps', async () => {
  const ctx = await setupTest();
  const sent = await ctx.put('shed-token-larkspur');

  await ctx.put('barn-token-foxglove');

  ctx.reply.text = 'the barn token is barn-token-foxglove';

  const kept = await ctx.read(sent);

  expect({ kept, authorizations: ctx.authorizations }).toStrictEqual({
    kept: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: {
        result: {
          kind: 'done',
          actionID: expect.any(String),
          sources: [],
          value: { text: 'the barn token is [secret removed]' },
        },
      },
    },
    authorizations: ['Bearer shed-token-larkspur'],
  });
});
