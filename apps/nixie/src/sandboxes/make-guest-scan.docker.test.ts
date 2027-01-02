import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createTestCertificate, openTestGuestProxies } from '@heynixie/network/test-utils';
import { GUEST_PROXY_PORT, GUEST_TUNNEL_PORT } from '@heynixie/sandbox';
import type { Guest } from '@heynixie/sandbox';
import { TEST_IMAGE, setupTestRuntime } from '@heynixie/sandbox-docker/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { buildVisitFeature } from '@heynixie/sandboxes/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { makeGuestScan } from './make-guest-scan.ts';

// A desktop on the public web in a real guest, which leaves through the real proxies and the real
// scan. Every name leads to one site, on this machine.
async function setupTest() {
  const docker = await setupTestRuntime();
  const certificate = await createTestCertificate(['pages.test']);

  // The path, the note and the body of each request that reached the site.
  const arrived: string[] = [];
  const cutOff: string[] = [];
  const poll = Promise.withResolvers<void>();

  const answerRequest = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);

    const body = await request.text();

    arrived.push(
      `${url.pathname}${url.search} ${request.headers.get('x-note') ?? ''} ${body}`.trim(),
    );

    request.signal.addEventListener('abort', () => {
      cutOff.push(url.pathname);
    });

    if (url.pathname === '/poll') {
      await poll.promise;
    }

    return new Response('a page');
  };

  const listen = { hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: answerRequest };
  const plain = Bun.serve(listen);
  const encrypted = Bun.serve({ ...listen, tls: certificate });

  onTestFinished(() => plain.stop(true));
  onTestFinished(() => encrypted.stop(true));

  const secretsService = secrets.create({
    browsers: buildTestBrowsers(),
    alsoKnown: new Set(['marrowfat-kept-7']),
  });

  const desktop = sandboxes.persistent({
    name: 'desktop',
    image: TEST_IMAGE,
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    network: 'public',
    pageAccount: 'browser',
    idleMs: 60_000,
    carryOver: null,
  });

  const feature = buildVisitFeature({ desktop });

  const testHost = await startTestHost({
    features: [feature],
    services: [
      sandboxes.create({
        runtime: docker.runtime,
        guestProxies: openTestGuestProxies(),
        scan: makeGuestScan(secretsService.scanText, () => 'no value was typed'),
        onFailure: () => {},
      }),
    ],
    workers: 'running',
  });

  const decoder = new TextDecoder();

  const run = async (guest: Guest, script: string): Promise<string> => {
    const result = await guest.exec({ argv: ['bun', '-e', script] });

    return decoder.decode(result.stdout.bytes).trim();
  };

  return {
    arrived,
    cutOff,
    answerPoll: poll.resolve,
    site: `http://pages.test:${String(plain.port)}`,
    encryptedSite: `https://pages.test:${String(encrypted.port)}`,
    open: async () => {
      const visited = await testHost.capability().act('kinds.visit', {});

      invariant(visited.kind === 'done', visited.kind);

      return desktop.open('main', { action: visited.actionID });
    },
    remove: () => testHost.write(feature, (tx) => desktop.remove(tx.wired, 'main')),

    // The status a request from the guest gets through the proxy on the port, or failed.
    ask: (guest: Guest, port: number, url: string, init: RequestInit = {}) =>
      run(
        guest,
        `const init = ${JSON.stringify(init)};
         const [reply] = await Promise.allSettled([fetch(${JSON.stringify(url)}, {
           ...init, proxy: 'http://127.0.0.1:${String(port)}', tls: { rejectUnauthorized: false },
         })]);
         console.log(reply.status === 'fulfilled' ? reply.value.status : 'failed');`,
      ),
    run,
  };
}

test('it keeps a kept secret in the address, a header or the body of a request from the site', async () => {
  const ctx = await setupTest();

  await using box = await ctx.open();

  const answers = [
    await ctx.ask(box, GUEST_PROXY_PORT, `${ctx.site}/plain`, { method: 'POST', body: 'peas' }),
    await ctx.ask(box, GUEST_PROXY_PORT, `${ctx.site}/?q=marrowfat-kept-7`),
    await ctx.ask(box, GUEST_PROXY_PORT, `${ctx.site}/?q=marrowfat%2Dkept%2D7`),
    await ctx.ask(box, GUEST_PROXY_PORT, ctx.site, { headers: { 'x-note': 'marrowfat-kept-7' } }),
    await ctx.ask(box, GUEST_PROXY_PORT, ctx.site, { method: 'POST', body: 'marrowfat-kept-7' }),
    await ctx.ask(box, GUEST_TUNNEL_PORT, ctx.site, { method: 'POST', body: 'marrowfat-kept-7' }),
  ];

  expect({ answers, arrived: ctx.arrived }).toStrictEqual({
    answers: ['200', '403', '403', '403', '403', '403'],
    arrived: ['/plain  peas'],
  });
});

test('it sends encrypted requests from the terminal and browser through their proxies', async () => {
  const ctx = await setupTest();

  await using box = await ctx.open();

  const terminal = await ctx.ask(box, GUEST_PROXY_PORT, `${ctx.encryptedSite}/terminal`);
  const browser = await ctx.ask(box, GUEST_TUNNEL_PORT, `${ctx.encryptedSite}/browser`);

  expect({ terminal, browser, arrived: ctx.arrived }).toStrictEqual({
    terminal: '200',
    browser: '200',
    arrived: ['/terminal', '/browser'],
  });
});

test('it reaches nothing past its proxies, by name or by address', async () => {
  const ctx = await setupTest();

  await using box = await ctx.open();

  const outcome = await ctx.run(
    box,
    `import { connect } from 'node:net';
     const urls = ['https://example.com/', 'https://1.1.1.1/', 'https://[2606:4700:4700::1111]/', ${JSON.stringify(ctx.site)}];
     const tries = await Promise.all(urls.map((url) => new Promise((resolve) => {
       const at = new URL(url);
       const socket = connect({ host: at.hostname.replace(/[[\\]]/g, ''), port: Number(at.port) || (at.protocol === 'https:' ? 443 : 80) });
       socket.once('connect', () => resolve('connected'));
       socket.once('error', () => resolve('failed'));
       setTimeout(() => resolve('silent'), 3000);
     })));
     console.log(tries.join(' '));
     process.exit(0);`,
  );

  expect({ outcome, arrived: ctx.arrived }).toStrictEqual({
    outcome: 'failed failed failed failed',
    arrived: [],
  });
});

test('it goes on loading an open page between two acts, and refuses its request with a kept secret', async () => {
  const ctx = await setupTest();
  const box = await ctx.open();

  await box.spawn({
    argv: [
      'bun',
      '-e',
      `const get = (path) => fetch(${JSON.stringify(ctx.site)} + path, { proxy: 'http://127.0.0.1:${String(GUEST_TUNNEL_PORT)}' });
       await get('/poll');
       await get('/?q=marrowfat-kept-7');
       await get('/after');`,
    ],
    maxMessageBytes: 1024,
  });

  await waitFor(() => {
    expect(ctx.arrived).toStrictEqual(['/poll']);
  });

  await box.close();

  ctx.answerPoll();

  await waitFor(() => {
    expect(ctx.arrived).toStrictEqual(['/poll', '/after']);
  });
});

test('it closes the proxies of a sandbox that ends, and every connection through them', async () => {
  const ctx = await setupTest();
  const box = await ctx.open();

  await box.spawn({
    argv: [
      'bun',
      '-e',
      `await fetch('${ctx.site}/poll', { proxy: 'http://127.0.0.1:${String(GUEST_PROXY_PORT)}' });`,
    ],
    maxMessageBytes: 1024,
  });

  await waitFor(() => {
    expect(ctx.arrived).toStrictEqual(['/poll']);
  });

  await ctx.remove();
  await box.close();

  await waitFor(() => {
    expect(ctx.cutOff).toStrictEqual(['/poll']);
  });
});
