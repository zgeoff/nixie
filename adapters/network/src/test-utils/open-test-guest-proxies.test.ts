import { expect, onTestFinished, test } from 'bun:test';
import { askProxy } from './ask-proxy.ts';
import { openTestGuestProxies } from './open-test-guest-proxies.ts';

test('it leads every name to a site on this machine', async () => {
  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => new Response(`the shed at ${request.headers.get('host') ?? ''}`),
  });

  onTestFinished(() => site.stop(true));

  const end = new AbortController();

  onTestFinished(() => {
    end.abort();
  });

  const proxy = await openTestGuestProxies().start({
    scan: () => null,
    carriesPages: false,
    signal: end.signal,
  });

  const origin = `shed.test:${String(site.port)}`;

  const reply = await askProxy(proxy.port, `GET http://${origin}/ HTTP/1.1\r\n\r\n`);

  expect(reply).toEndWith(`the shed at ${origin}`);
});
