import { expect, onTestFinished, test } from 'bun:test';
import { startCheckingProxy } from '@heynixie/egress/address';
import { updateEnv } from '@zgeoff/testing';
import { makePushFetch } from './make-push-fetch';

async function setupTest() {
  const checked: string[] = [];
  const received: string[] = [];

  const proxy = await startCheckingProxy({
    checkAddress: (address) => {
      checked.push(address);

      return true;
    },
    resolveHost: (host) => Promise.resolve([host]),
    scanURL: () => Promise.resolve(),
    scanText: () => Promise.resolve(),
    canTunnel: true,
  });

  onTestFinished(() => proxy.stop());

  const answerPush = (request: Request): Response => {
    received.push(`${request.method} ${new URL(request.url).pathname}`);

    return new Response(null, { status: 201 });
  };

  const pushService = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: answerPush,
  });

  onTestFinished(() => pushService.stop(true));

  return {
    checked,
    received,
    pushURL: `http://127.0.0.1:${String(pushService.port)}/send/browser-one`,
    fetch: makePushFetch(`http://127.0.0.1:${String(proxy.port)}`),
  };
}

test.each([{ noProxy: undefined }, { noProxy: '127.0.0.1' }, { noProxy: '*' }])(
  'it sends a push through the proxy, which checks its address, with NO_PROXY set to $noProxy',
  async (row) => {
    const ctx = await setupTest();

    updateEnv('NO_PROXY', row.noProxy);
    updateEnv('no_proxy', row.noProxy);

    const response = await ctx.fetch(ctx.pushURL, { method: 'POST', body: 'a notice' });

    expect([response.status, ctx.checked, ctx.received]).toStrictEqual([
      201,
      ['127.0.0.1'],
      ['POST /send/browser-one'],
    ]);
  },
);
