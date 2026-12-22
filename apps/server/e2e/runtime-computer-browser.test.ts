import { expect, onTestFinished, test } from 'bun:test';
import { buildKey } from '@heynixie/secret-scan/test-utils';
import { makeHasTool, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';

async function setupTest() {
  const phrase = 'orchard-gate-plum-41';

  // the Cookie header of each request the checkout took
  const checkouts: string[] = [];

  const site = Bun.serve({
    port: 0,
    routes: {
      '/start': () =>
        new Response(`<script>location.href = "/booking?token=${buildKey('hex', 32)}"</script>`, {
          headers: { 'content-type': 'text/html' },
        }),
      '/booking': () =>
        new Response(
          `<form method="post" action="/checkout"><input type="hidden" name="csrfToken" value="${buildKey('hex', 32)}"></form><script>document.forms[0].submit()</script>`,
          { headers: { 'content-type': 'text/html' } },
        ),
      '/blocked': () =>
        new Response(
          `<form method="post" action="/checkout"><input type="hidden" name="memo" value="${phrase}"></form><script>document.forms[0].submit()</script>`,
          { headers: { 'content-type': 'text/html' } },
        ),
      '/add': () =>
        new Response('<h1>Added to cart</h1>', {
          headers: {
            'content-type': 'text/html',
            'set-cookie': `cart=${buildKey('alphanumeric', 26)}%3Fkey%3D${buildKey('hex', 32)}; Path=/`,
          },
        }),
      '/remember': () =>
        new Response('<h1>Remembered</h1>', {
          headers: { 'content-type': 'text/html', 'set-cookie': `note=${phrase}; Path=/` },
        }),
      '/checkout': (request) => {
        checkouts.push(request.headers.get('cookie') ?? '');

        return new Response('<h1>Checkout</h1><p>Your basket holds one tea.</p>', {
          headers: { 'content-type': 'text/html' },
        });
      },
    },
  });

  onTestFinished(() => site.stop(true));

  const nixie = await startE2ENixie({ extraConfig: ['vault: {}'] });

  const process = nixie.harness.start();

  await process.ready;

  const siteURL = `http://pages.test:${String(site.port)}/`;
  const isTurn = makeHasTool('mcp__nixie__computer_browser_navigate');

  return {
    siteURL,
    checkouts,
    addVaultEntry: () =>
      process.request('addVaultEntry', {
        label: 'library card',
        origin: 'https://library.test',
        username: 'nix@example.net',
        password: phrase,
      }),
    addNavigateReplies: (openPath: string, url: string) => {
      nixie.model.addReplies(
        {
          when: isTurn,
          toolUse: {
            name: 'mcp__nixie__computer_browser_open',
            input: { url: `${siteURL}${openPath}` },
          },
        },
        {
          when: isTurn,
          toolUse: { name: 'mcp__nixie__computer_browser_navigate', input: { tab: 't1', url } },
        },
        { when: isTurn, text: 'I went to the checkout.' },
      );
    },
    send: (text: string) => process.request('sendMessage', { thread: 'conversation', text }),

    // the last model request, which follows the navigate and holds its result
    readLastRequest: () =>
      waitFor(() => {
        expect(nixie.model.requests).toHaveLength(3);

        return JSON.stringify(nixie.model.requests.at(-1)?.body ?? null);
      }),
  };
}

test('it follows a page navigation and submits a form when both carry a site token', async () => {
  const ctx = await setupTest();

  ctx.addNavigateReplies('add', `${ctx.siteURL}start`);

  ignoreRejection(
    ctx.send('Continue to the booking page.'),
    'a failed send never starts the turn that the test waits for',
  );

  const last = await ctx.readLastRequest();

  expect(ctx.checkouts).toHaveLength(1);
  expect(last).toContain('Your basket holds one tea.');
});

test('it reports a blocked form submission when a site sends a vault password', async () => {
  const ctx = await setupTest();

  await ctx.addVaultEntry();

  ctx.addNavigateReplies('add', `${ctx.siteURL}blocked`);

  ignoreRejection(
    ctx.send('Check the booking page.'),
    'a failed send never starts the turn that the test waits for',
  );

  const last = await ctx.readLastRequest();

  expect(ctx.checkouts).toHaveLength(0);
  expect(last).toContain('SECRET_REFUSED');
});

test('it opens a page on a site after the site set a cart cookie that looks like a key', async () => {
  const ctx = await setupTest();

  ctx.addNavigateReplies('add', `${ctx.siteURL}checkout`);

  ignoreRejection(
    ctx.send('Add the tea to the cart and go to the checkout.'),
    'a failed send never starts the turn that the test waits for',
  );

  const last = await ctx.readLastRequest();

  expect({
    checkouts: ctx.checkouts,
    isRefused: last.includes('SECRET_REFUSED'),
    isShown: last.includes('Your basket holds one tea.'),
  }).toStrictEqual({
    checkouts: [`cart=${buildKey('alphanumeric', 26)}%3Fkey%3D${buildKey('hex', 32)}`],
    isRefused: false,
    isShown: true,
  });
});

test('it refuses to open a page whose address holds a key, after the site set a cart cookie', async () => {
  const ctx = await setupTest();

  ctx.addNavigateReplies('add', `${ctx.siteURL}checkout?ref=ghp_${buildKey('alphanumeric', 36)}`);

  ignoreRejection(
    ctx.send('Add the tea to the cart and go to the checkout.'),
    'a failed send never starts the turn that the test waits for',
  );

  const last = await ctx.readLastRequest();

  expect({ checkouts: ctx.checkouts, isRefused: last.includes('SECRET_REFUSED') }).toStrictEqual({
    checkouts: [],
    isRefused: true,
  });
});

test('it refuses to open a page while a cookie for the site holds a vault password', async () => {
  const ctx = await setupTest();

  await ctx.addVaultEntry();

  ctx.addNavigateReplies('remember', `${ctx.siteURL}checkout`);

  ignoreRejection(
    ctx.send('Go to the checkout.'),
    'a failed send never starts the turn that the test waits for',
  );

  const last = await ctx.readLastRequest();

  expect({ checkouts: ctx.checkouts, isRefused: last.includes('SECRET_REFUSED') }).toStrictEqual({
    checkouts: [],
    isRefused: true,
  });
});
