import { expect, test } from 'bun:test';
import { CONTROL_CLOSE, CONTROL_OPEN } from '@heynixie/computer-wire';
import { ignoreRejection, systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildFramePage } from '../test-utils/build-frame-page.ts';
import { buildShopPages } from '../test-utils/build-shop-pages.ts';
import { buildTestCard } from '../test-utils/build-test-card.ts';
import { buildControlAsk, findTestControl } from '../test-utils/find-test-control.ts';
import type { TestBrowserOptions } from '../test-utils/start-test-browser.ts';
import { readShownPage } from '../test-utils/start-test-browser.ts';
import { startTestFill } from '../test-utils/start-test-fill.ts';
import { readLanding } from './read-landing.ts';

function setupTest(options: Partial<TestBrowserOptions> = {}) {
  return startTestFill({ ...options, pages: { ...buildShopPages(), ...options.pages } });
}

test('it fills the username and the password, presses submit and reads the page after', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-in');

  const reply = await ctx.fill(page, {
    plain: { Email: 'marlow@shop.example' },
    secrets: { Password: 'tide-pool 7&' },
    submit: 'Sign in',
  });

  expect(reply).toStrictEqual({
    kind: 'typed-secrets',
    stoppedAt: null,
    hasFilled: true,
    text: 'Welcome back',
  });

  expect(ctx.site.arrived.at(-1)).toMatchObject({
    line: 'POST shop.example/signed-in',
    body: 'email=marlow%40shop.example&password=tide-pool+7%26',
  });

  expect(ctx.found).toStrictEqual([
    {
      origin: ctx.shop,
      submitPostsTo: ctx.shop,
      controls: [{ control: 'E2', origin: ctx.shop, depth: 0 }],
    },
  ]);
});

test('it gives no words of another site that the submit leads to', async () => {
  const ctx = await setupTest({
    pages: {
      '/signed-in': (_, port) =>
        Response.redirect(`https://reef.example:${String(port)}/paid`, 303),
    },
  });

  const page = await ctx.open('/sign-in');
  const reply = await ctx.fill(page, { secrets: { Password: 'tide-pool' }, submit: 'Sign in' });

  expect(reply).toMatchObject({ kind: 'typed-secrets', stoppedAt: null, text: null });
});

test('it uses the same form destination in the saved view and live reading for a script button', async () => {
  const ctx = await setupTest({
    pages: {
      '/script-sign-in': `<form method="post" action="/signed-in">
        <label>Email <input type="email" autocomplete="username" name="email"></label>
        <label>Password <input type="password" autocomplete="current-password" name="password"></label>
        <button type="button" onclick="this.form.requestSubmit()">Sign in</button></form>`,
    },
  });

  const page = await ctx.open('/script-sign-in');

  const reply = await ctx.fill(page, {
    plain: { Email: 'sedge@example.test' },
    secrets: { Password: 'lichen-window-38' },
    submit: 'Sign in',
  });

  expect({
    saved: findTestControl(page, 'Sign in').postsTo,
    live: ctx.found.at(-1)?.submitPostsTo,
    reply,
    request: ctx.site.arrived.at(-1)?.line,
  }).toMatchObject({
    saved: null,
    live: null,
    reply: { kind: 'typed-secrets', stoppedAt: null, hasFilled: true },
    request: 'POST shop.example/signed-in',
  });
});

test('it leaves the words of a frame of another site out of the page after a fill', async () => {
  const ctx = await setupTest({
    pages: { '/signed-in': buildFramePage((port) => `https://reef.example:${port}/paid`) },
  });

  const page = await ctx.open('/sign-in');
  const reply = await ctx.fill(page, { secrets: { Password: 'tide-pool' }, submit: 'Sign in' });

  expect(reply).toMatchObject({ kind: 'typed-secrets', stoppedAt: null, text: 'Gate' });
});

test('it fills a card and presses once while the total still matches', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');
  const reply = await ctx.fill(page, { secrets: buildTestCard(), submit: 'Pay', keepsTotal: true });

  expect(reply).toMatchObject({ kind: 'typed-secrets', stoppedAt: null, text: 'Thank you' });
  expect(ctx.site.arrived.at(-1)?.body).toBe('number=4242+4242+4242+4242&month=04&code=123');
});

test.each([
  {
    widget: 'a list with a four-digit year label',
    year: '<select aria-label="Year" name="year"><option value="">Choose</option><option value="next">2031</option></select>',
    submittedYear: 'next',
  },
  {
    widget: 'a field limited to four characters',
    year: '<input aria-label="Year" name="year" maxlength="4" autocomplete="cc-exp">',
    submittedYear: '2031',
  },
  {
    widget: 'a field limited to two characters',
    year: '<input aria-label="Year" name="year" maxlength="2">',
    submittedYear: '31',
  },
])('it fills selected card fields with $widget', async (row) => {
  const ctx = await setupTest({
    pages: {
      '/checkout': `<p>Total $41.20</p><form method="post" action="/paid">
        <input aria-label="Card number" name="number">
        <select aria-label="Month" name="month"><option value="">Choose</option><option value="4">April</option></select>
        ${row.year}
        <input aria-label="Code" name="code"><button>Pay</button></form>`,
    },
  });

  const page = await ctx.open('/checkout');

  const reply = await ctx.fill(page, {
    cardFields: {
      'Card number': 'number',
      Month: 'expiryMonth',
      Year: 'expiryYear',
      Code: 'securityCode',
    },
    secrets: { 'Card number': 'fixture-card', Month: '04', Year: '31', Code: '737' },
    submit: 'Pay',
    keepsTotal: true,
  });

  expect({ reply, post: ctx.site.arrived.at(-1)?.body }).toStrictEqual({
    reply: { kind: 'typed-secrets', stoppedAt: null, hasFilled: true, text: 'Thank you' },
    post: `number=fixture-card&month=4&year=${row.submittedYear}&code=737`,
  });
});

test('it tells of the tab that left the page after the submit', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-in');

  await ctx.fill(page, { secrets: { Password: 'tide-pool' }, submit: 'Sign in' });

  await waitFor(() => {
    expect(ctx.news).toStrictEqual([{ tab: 't1', page: 1, news: 'left' }]);
  });

  expect(ctx.state.tabs.get('t1')?.typedOn).toBeNull();
});

test('it types nothing when nixie opens no value', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-in');

  const reply = await ctx.fill(page, {
    plain: { Email: 'marlow@shop.example' },
    secrets: { Password: 'tide-pool' },
    submit: 'Sign in',
    isRefused: true,
  });

  const typed = await ctx.runScript(
    "[...document.querySelectorAll('input')].map((el) => el.value).join('')",
  );

  expect(reply).toMatchObject({ stoppedAt: { kind: 'site' }, hasFilled: false });
  expect(typed).toBe('');
});

test('it asks nixie for nothing when the total differs before it types', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');

  await ctx.runScript("document.querySelector('#total').textContent = 'Total €99.00'");

  const reply = await ctx.fill(page, { secrets: buildTestCard(), submit: 'Pay', keepsTotal: true });

  expect(reply).toMatchObject({
    stoppedAt: { kind: 'expect', control: page.total?.control },
    hasFilled: false,
  });

  expect(ctx.found).toStrictEqual([]);
});

test.each([
  ["document.querySelector('#total').textContent = 'Total €99.00'", 'expect'],
  ["document.querySelector('form').action = 'https://other.example/paid'", 'changed'],
  ["document.querySelector('[name=number]').autocomplete = 'off'", 'changed'],
  ["document.querySelector('[name=code]').remove()", 'changed'],
  ["document.querySelector('button').remove()", 'changed'],
  ["document.querySelector('[name=number]').type = 'search'", 'changed'],
])('it types no card when the page runs %s while nixie opens it', async (script, kind) => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');

  const reply = await ctx.fill(page, {
    secrets: buildTestCard(),
    submit: 'Pay',
    keepsTotal: true,
    onOpening: () => ctx.runScript(script),
  });

  const stopped: string | null =
    reply.kind === 'typed-secrets' ? (reply.stoppedAt?.kind ?? null) : reply.kind;

  const hasFilled = reply.kind === 'typed-secrets' && reply.hasFilled;

  expect({ stopped, hasFilled }).toStrictEqual({ stopped: kind, hasFilled: false });
});

test('it types nothing when the tab moves on while nixie opens the values', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-in');

  const reply = await ctx.fill(page, {
    secrets: { Password: 'tide-pool' },
    submit: 'Sign in',
    onOpening: async () => {
      await ctx.answer({
        kind: 'navigate',
        tab: 't1',
        url: `${ctx.shop}/sign-in?again`,
        withPicture: false,
      });
    },
  });

  expect(reply).toMatchObject({ stoppedAt: { kind: 'changed' }, hasFilled: false });
  expect(ctx.news).toStrictEqual([]);
});

test('it presses nothing and clears the card when the total changes after it typed', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');

  await ctx.runScript(
    "document.querySelector('[name=code]').addEventListener('input', () => { document.querySelector('#total').textContent = 'Total €99.00'; })",
  );

  const reply = await ctx.fill(page, { secrets: buildTestCard(), submit: 'Pay', keepsTotal: true });

  const left = await ctx.runScript(
    "document.querySelector('[name=number]').value + document.querySelector('[name=code]').value",
  );

  await waitFor(() => {
    expect(ctx.news).toStrictEqual([{ tab: 't1', page: 1, news: 'card-gone' }]);
  });

  expect(reply).toMatchObject({ stoppedAt: { kind: 'expect' }, hasFilled: true });
  expect(left).toBe('');
  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/checkout']);
});

test('it clears selected unmarked card fields when the total changes before submit', async () => {
  const ctx = await setupTest({
    pages: {
      '/checkout': `<p id="total">Total €41.20</p><form method="post" action="/paid">
        <input aria-label="Card number" name="number">
        <select aria-label="Year" name="year"><option value="2031">2031</option></select>
        <input aria-label="Code" name="code" oninput="if (this.value) document.querySelector('#total').textContent = 'Total €99.00'">
        <button>Pay</button></form>`,
    },
  });

  const page = await ctx.open('/checkout');

  const reply = await ctx.fill(page, {
    cardFields: { 'Card number': 'number', Year: 'expiryYear', Code: 'securityCode' },
    secrets: { 'Card number': 'fixture-card', Year: '31', Code: '737' },
    submit: 'Pay',
    keepsTotal: true,
  });

  expect({
    reply,
    values: await ctx.runScript(
      "[...document.querySelectorAll('input, select')].map((el) => el.value)",
    ),
    lines: ctx.site.readLines(),
  }).toStrictEqual({
    reply: {
      kind: 'typed-secrets',
      stoppedAt: { kind: 'expect', control: page.total?.control },
      hasFilled: true,
      text: expect.stringContaining('Total €99.00'),
    },
    values: ['', '', ''],
    lines: ['GET shop.example/checkout'],
  });
});

test.each([
  { label: 'stayed', stop: ' onsubmit="return false"', hasCardField: true, hasMoved: false },
  { label: 'reloaded', stop: '', hasCardField: false, hasMoved: true },
])('it reports the site and card fields after an unmarked checkout $label', async (row) => {
  const form = `<form method="post" action="/checkout"${row.stop}>
    <input aria-label="Card number"><button>Pay</button></form>`;

  const ctx = await setupTest({ pages: { '/checkout': form } });
  const page = await ctx.open('/checkout');

  await ctx.fill(page, {
    cardFields: { 'Card number': 'number' },
    secrets: { 'Card number': 'fixture-card' },
    submit: 'Pay',
  });

  const tab = ctx.state.tabs.get(page.tab);

  invariant(tab);

  const reply = await readLanding(
    tab,
    {
      kind: 'read-landing',
      tab: page.tab,
      page: page.page,
      paymentOrigins: [],
      timeLimitMs: 1000,
    },
    { clock: systemClock, signal: new AbortController().signal, settleMs: 20 },
  );

  expect(reply).toStrictEqual({
    kind: 'landing',
    origin: ctx.shop,
    address: `${ctx.shop}/checkout`,
    hasMoved: row.hasMoved,
    hasPasswordField: false,
    hasCardField: row.hasCardField,
    bankCheck: 'none',
  });
});

test('it cancels the press when the page redraws its total as the press lands', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');

  await ctx.runScript(
    "document.querySelector('button').addEventListener('mousedown', () => { document.querySelector('#total').textContent = 'Total €99.00'; })",
  );

  const reply = await ctx.fill(page, { secrets: buildTestCard(), submit: 'Pay', keepsTotal: true });

  expect(reply).toMatchObject({ stoppedAt: { kind: 'expect' }, hasFilled: true });
  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/checkout']);
});

test('it cancels the press on a submit inside a shadow root when the total changes as it lands', async () => {
  const ctx = await setupTest({
    pages: {
      '/checkout': `<p id="total">Total €41.20</p><check-out><template shadowrootmode="open">
        <form method="post" action="/paid"><input aria-label="Card number" autocomplete="cc-number">
        <button disabled>Pay</button></form></template></check-out><script>
        document.querySelector('check-out').addEventListener('input', (event) => {
          event.currentTarget.shadowRoot.querySelector('button').disabled = false;
        });</script>`,
    },
  });

  const page = await ctx.open('/checkout');

  await ctx.runScript(
    "document.querySelector('check-out').shadowRoot.querySelector('button').addEventListener('mousedown', () => { document.querySelector('#total').textContent = 'Total €99.00'; })",
  );

  const reply = await ctx.fill(page, {
    secrets: { 'Card number': '4242 4242 4242 4242' },
    submit: 'Pay',
    keepsTotal: true,
  });

  const left = await ctx.runScript(
    "document.querySelector('check-out').shadowRoot.querySelector('input').value",
  );

  expect({ reply, left, lines: ctx.site.readLines() }).toStrictEqual({
    reply: {
      kind: 'typed-secrets',
      stoppedAt: { kind: 'expect', control: page.total?.control },
      hasFilled: true,
      text: expect.stringContaining('Total €99.00'),
    },
    left: '',
    lines: ['GET shop.example/checkout'],
  });
});

test('it gives no picture while a field inside a shadow root holds a card', async () => {
  const ctx = await setupTest({
    pages: {
      '/checkout': `<check-out><template shadowrootmode="open"><form onsubmit="return false">
        <input aria-label="Card number" autocomplete="cc-number"><button>Pay</button></form></template></check-out>`,
    },
  });

  const page = await ctx.open('/checkout');

  await ctx.fill(page, { secrets: { 'Card number': '4242 4242 4242 4242' }, submit: 'Pay' });

  const read = await ctx.answer({ kind: 'read', tab: 't1', withPicture: true });

  expect(readShownPage(read).picture).toBeNull();
});

test.each([
  { action: 'https://login.example:PORT/signed-in', button: '', host: 'login.example' },
  { action: '//login.example:PORT/signed-in', button: '', host: 'login.example' },
  {
    action: '/signed-in',
    button: 'formaction="https://login.example:PORT/signed-in"',
    host: 'login.example',
  },
  { action: 'HTTPS://SHOP.EXAMPLE:PORT/a/../signed-in', button: '', host: 'shop.example' },
])('it opens values for the live submission from $action with $button', async (row) => {
  const ctx = await setupTest({
    pages: {
      '/form': (_request, port) =>
        new Response(
          `<form method="post" action="${row.action}"><input aria-label="Password" type="password" name="password"><button ${row.button}>Sign in</button></form>`.replaceAll(
            'PORT',
            String(port),
          ),
          { headers: { 'Content-Type': 'text/html' } },
        ),
    },
  });

  const page = await ctx.open('/form');
  const reply = await ctx.fill(page, { secrets: { Password: 'tide-pool' }, submit: 'Sign in' });

  expect({ reply, asked: ctx.found, arrived: ctx.site.arrived.at(-1) }).toMatchObject({
    reply: { kind: 'typed-secrets', stoppedAt: null, hasFilled: true },
    asked: [
      {
        origin: ctx.shop,
        submitPostsTo: `https://${row.host}:${ctx.site.port}`,
        controls: [{ control: 'E1', origin: ctx.shop, depth: 0 }],
      },
    ],
    arrived: { line: `POST ${row.host}/signed-in`, body: 'password=tide-pool' },
  });
});

test('it asks the host to open the card with the live form destination on another origin', async () => {
  const ctx = await setupTest({
    pages: {
      '/checkout': (_request, port) =>
        new Response(
          `<form method="post" action="https://till.example:${String(port)}/paid">
          <input aria-label="Card number" name="number"><button>Pay</button></form>`,
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        ),
    },
  });

  const page = await ctx.open('/checkout');

  const reply = await ctx.fill(page, {
    cardFields: { 'Card number': 'number' },
    secrets: { 'Card number': 'fixture-card' },
    submit: 'Pay',
  });

  expect({ reply, asked: ctx.found, lines: ctx.site.readLines() }).toStrictEqual({
    reply: { kind: 'typed-secrets', stoppedAt: null, hasFilled: true, text: null },
    asked: [
      {
        controls: [
          { control: findTestControl(page, 'Card number').control, origin: ctx.shop, depth: 0 },
        ],
        origin: ctx.shop,
        submitPostsTo: `https://till.example:${String(ctx.site.port)}`,
      },
    ],
    lines: ['GET shop.example/checkout', 'POST till.example/paid'],
  });
});

test('it types no password if the submit destination changes while nixie opens it', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-in');

  const reply = await ctx.fill(page, {
    secrets: { Password: 'orchid-drum' },
    submit: 'Sign in',
    onOpening: () =>
      ctx.runScript(
        `document.querySelector('button').formAction = 'https://login.example:${ctx.site.port}/signed-in'`,
      ),
  });

  expect({
    reply,
    typed: await ctx.runScript("document.querySelector('[name=password]').value"),
    lines: ctx.site.readLines(),
  }).toMatchObject({
    reply: { kind: 'typed-secrets', stoppedAt: { kind: 'changed' }, hasFilled: false },
    typed: '',
    lines: ['GET shop.example/sign-in'],
  });
});

test('it types no password into a frame of another site, whose form posts to that site', async () => {
  const ctx = await setupTest({
    pages: {
      '/login': (_request, port) =>
        new Response(
          `<iframe width="400" height="200" src="https://login.example:${String(port)}/sign-in"></iframe>`,
          { headers: { 'Content-Type': 'text/html' } },
        ),
    },
  });

  const page = await ctx.open('/login');

  const reply = await ctx.fill(page, {
    secrets: { Password: 'tide-pool' },
    submit: 'Sign in',
    isRefused: true,
  });

  expect({ reply, asked: ctx.found }).toMatchObject({
    reply: { kind: 'typed-secrets', stoppedAt: { kind: 'site' }, hasFilled: false },
    asked: [
      {
        origin: ctx.shop,
        submitPostsTo: `https://login.example:${ctx.site.port}`,
        controls: [{ origin: `https://login.example:${ctx.site.port}`, depth: 1 }],
      },
    ],
  });
});

test('it fills a card into a payment frame whose form posts to its own origin', async () => {
  const ctx = await setupTest({
    pages: {
      '/card':
        '<form method="post" action="/token"><input aria-label="Card number" autocomplete="cc-number"></form>',
    },
  });

  const page = await ctx.open('/framed');

  const reply = await ctx.fill(page, {
    secrets: { 'Card number': '4242 4242 4242 4242' },
    submit: 'Pay',
  });

  expect(reply).toMatchObject({ kind: 'typed-secrets', stoppedAt: null, text: 'Thank you' });
});

test('it ends a fill on a page that never yields once the ask is given up', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-in');

  const reply = await ctx.fill(page, {
    secrets: { Password: 'tide-pool' },
    submit: 'Sign in',
    signal: AbortSignal.timeout(500),
    onOpening: () => {
      ignoreRejection(ctx.runScript('for (;;) {}'), 'the page closes with the test');

      return Promise.resolve();
    },
  });

  expect(reply).toStrictEqual({ kind: 'stopped', reason: 'failed', mayHaveActed: true });
});

test('it answers a fill that was given up under way only once the card is off the page again', async () => {
  const abort = new AbortController();

  const ctx = await setupTest({
    pages: {
      '/stalls': `<form method="post" action="/paid">
        <input aria-label="Card number" autocomplete="cc-number" onfocus="stall()" oninput="tell(this.value === '' ? '/emptied' : '/typed')">
        <button>Pay</button></form><script>
        const tell = (path) => { const call = new XMLHttpRequest(); call.open('POST', path, false); call.send(); };
        const stall = () => { tell('/begun'); const from = Date.now(); while (Date.now() - from < 4000); };
      </script>`,
      '/begun': () => {
        abort.abort();

        return new Response('');
      },
      '/typed': '',
      '/emptied': '',
    },
  });

  const page = await ctx.open('/stalls');

  const reply = await ctx.fill(page, {
    secrets: { 'Card number': '4242 4242 4242 4242' },
    submit: 'Pay',
    signal: abort.signal,
  });

  expect({ kind: reply.kind, arrived: ctx.site.readLines() }).toStrictEqual({
    kind: 'stopped',
    arrived: [
      'GET shop.example/stalls',
      'POST shop.example/begun',
      'POST shop.example/typed',
      'POST shop.example/emptied',
    ],
  });
});

test('it fills a card into a frame of another origin, and names that origin to nixie', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/framed');

  const reply = await ctx.fill(page, {
    plain: { Name: 'M Marlow' },
    secrets: { 'Card number': '4242 4242 4242 4242' },
    submit: 'Pay',
    keepsTotal: true,
  });

  expect(ctx.found).toMatchObject([
    {
      origin: ctx.shop,
      controls: [{ origin: `https://pay.example:${String(ctx.site.port)}`, depth: 1 }],
    },
  ]);

  expect(reply).toMatchObject({ kind: 'typed-secrets', stoppedAt: null, text: 'Thank you' });
});

test('it types no plain value into a frame that takes no secret', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/framed');
  const reply = await ctx.fill(page, { plain: { Name: 'M Marlow' }, secrets: {}, submit: 'Pay' });

  expect(reply).toMatchObject({ stoppedAt: { kind: 'control' }, hasFilled: false });
});

test('it fills a field that takes a value only after the one before it', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');

  await ctx.runScript(
    "(() => { const code = document.querySelector('[name=code]'); code.disabled = true; document.querySelector('select').addEventListener('change', () => setTimeout(() => { code.disabled = false; }, 100)); })()",
  );

  const reply = await ctx.fill(page, { secrets: buildTestCard(), submit: 'Pay', keepsTotal: true });

  expect(reply).toMatchObject({ stoppedAt: null });
});

test('it leaves a typed value out of the page it reads after', async () => {
  const ctx = await setupTest({
    pages: {
      '/stays':
        '<form onsubmit="return false"><input aria-label="Phrase" name="phrase"><button>Send</button></form>',
    },
  });

  const page = await ctx.open('/stays');
  const reply = await ctx.fill(page, { secrets: { Phrase: 'tide-pool' }, submit: 'Send' });
  const read = await ctx.answer({ kind: 'read', tab: 't1', withPicture: false });

  expect(reply).toMatchObject({ stoppedAt: null, hasFilled: true });
  expect(JSON.stringify([reply, read])).not.toInclude('tide-pool');
});

test('it asks nixie about each request while the page holds a typed value', async () => {
  const asked: string[] = [];

  const ctx = await setupTest({
    checkRequest: (request) => {
      asked.push(`${new URL(request.url).pathname} ${String(request.text.includes('tide-pool'))}`);

      const refusal = request.url.includes('/leak') ? 'it holds the password' : null;

      return Promise.resolve(refusal);
    },
    pages: {
      '/leaky':
        '<form onsubmit="return false"><input aria-label="Password" type="password" oninput="fetch(\'/leak\', { method: \'POST\', body: this.value })"><button>Send</button></form>',
    },
  });

  const page = await ctx.open('/leaky');

  await ctx.fill(page, { secrets: { Password: 'tide-pool' }, submit: 'Send' });

  expect(asked).toStrictEqual(['/leak true']);
  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/leaky']);
});

test('it asks nixie about a request that the page sends as the tab leaves it', async () => {
  const asked: string[] = [];

  const ctx = await setupTest({
    checkRequest: (request) => {
      asked.push(new URL(request.url).pathname);

      const refusal = request.text.includes('tide-pool') ? 'it holds the password' : null;

      return Promise.resolve(refusal);
    },
    pages: {
      '/leaving':
        '<form onsubmit="return false"><input aria-label="Password" type="password"><button>Send</button></form><script>for (const kind of ["pagehide", "unload"]) addEventListener(kind, () => navigator.sendBeacon("/last-" + kind, document.querySelector("input").value))</script>',
    },
  });

  const page = await ctx.open('/leaving');

  await ctx.fill(page, { secrets: { Password: 'tide-pool' }, submit: 'Send' });

  await ctx.answer({
    kind: 'navigate',
    tab: 't1',
    url: `https://other.example:${String(ctx.site.port)}/sign-in`,
    withPicture: false,
  });

  await waitFor(() => {
    expect(asked).toContain('/last-pagehide');
    expect(ctx.news).toStrictEqual([{ tab: 't1', page: 1, news: 'left' }]);
  });

  expect(ctx.site.arrived.filter((request) => request.body.includes('tide-pool'))).toStrictEqual(
    [],
  );
});

test('it submits nothing when the control goes disabled as the press lands', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');

  await ctx.runScript(
    "document.querySelector('button').addEventListener('mouseup', (event) => { event.currentTarget.disabled = true; })",
  );

  const reply = await ctx.fill(page, { secrets: buildTestCard(), submit: 'Pay', keepsTotal: true });

  expect(reply).toMatchObject({ stoppedAt: { kind: 'submit' }, hasFilled: true });
  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/checkout']);
});

test('it lets a person press the control by hand after it cancelled a press', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');

  await ctx.runScript(
    "document.querySelector('button').addEventListener('mousedown', () => { document.querySelector('#total').textContent = 'Total €99.00'; }, { once: true })",
  );

  await ctx.fill(page, { secrets: buildTestCard(), submit: 'Pay', keepsTotal: true });
  await ctx.state.tabs.get('t1')?.page.click('button');

  await waitFor(() => {
    expect(ctx.site.readLines().at(-1)).toBe('POST shop.example/paid');
  });
});

test('it keeps to its stops when the page says that its full card field is empty', async () => {
  const ctx = await setupTest({
    pages: {
      '/lies':
        '<form onsubmit="return false"><input aria-label="Card number" autocomplete="cc-number"><button>Pay</button></form><script>document.querySelector("form").addEventListener("submit", () => { document.querySelectorAll = () => []; Object.defineProperty(document.querySelector("input"), "value", { get: () => "" }); })</script>',
    },
  });

  const page = await ctx.open('/lies');

  await ctx.fill(page, { secrets: { 'Card number': '4242 4242 4242 4242' }, submit: 'Pay' });

  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Pay') });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'card-held' });
});

test.each([
  {
    fields: 'marked',
    autocomplete: ' autocomplete="cc-number"',
    cardFields: {},
    role: 'card-number',
    skipped: null,
  },
  {
    fields: 'selected',
    autocomplete: '',
    cardFields: { cardFields: { 'Card number': 'number' } },
    role: null,
    skipped: 'nothing on it marks a sign-in field',
  },
] as const)(
  'it gives no picture, takes no act and hides the value of $fields card fields that still hold a card',
  async (row) => {
    const ctx = await setupTest({
      pages: {
        '/stays-4242': `<form onsubmit="return false"><input aria-label="Card number"${row.autocomplete}><button>Pay</button></form>`,
      },
    });

    const page = await ctx.open('/stays-4242');

    await ctx.fill(page, {
      ...row.cardFields,
      secrets: { 'Card number': '4242 4242 4242 4242' },
      submit: 'Pay',
    });

    const pay = buildControlAsk(page, 'Pay');
    const picture = { tab: pay.tab, page: pay.page, control: pay.control, expect: pay.expect };

    const read = await ctx.answer({ kind: 'read', tab: 't1', withPicture: true });

    const stopped = [
      await ctx.answer({ kind: 'click', ...pay }),
      await ctx.answer({ kind: 'picture-control', ...picture }),
      await ctx.answer({ kind: 'scroll', tab: 't1', to: 'down', withPicture: false }),
      await ctx.answer({
        kind: 'upload',
        ...pay,
        files: [{ name: 'note.txt', mediaType: 'text/plain', base64: 'YWJj' }],
      }),
    ];

    expect(stopped).toMatchObject([
      { reason: 'card-held' },
      { reason: 'card-held' },
      { reason: 'card-held' },
      { reason: 'card-held' },
    ]);

    // The whole read is pinned, because its address and float points can hold '4242' with no card in
    // it, so a search of its JSON for a part of the card fails. The path holds '4242' on purpose.
    expect(read).toStrictEqual({
      kind: 'page',
      page: {
        tab: 't1',
        page: 1,
        address: `${ctx.shop}/stays-4242`,
        status: 200,
        title: '',
        text: `${CONTROL_OPEN}E1${CONTROL_CLOSE}Pay${CONTROL_OPEN}E2${CONTROL_CLOSE}`,
        controls: [
          {
            control: 'E1',
            role: 'textbox',
            name: 'Card number',
            value: null,
            address: null,
            isPlainLink: false,
            takesPassword: false,
            postsTo: null,
            form: 0,
            frame: `${ctx.shop}/stays-4242`,
            depth: 0,
            point: { x: expect.any(Number), y: expect.any(Number) },
          },
          {
            control: 'E2',
            role: 'button',
            name: 'Pay',
            value: null,
            address: null,
            isPlainLink: false,
            takesPassword: false,
            postsTo: ctx.shop,
            form: 0,
            frame: `${ctx.shop}/stays-4242`,
            depth: 0,
            point: { x: expect.any(Number), y: expect.any(Number) },
          },
        ],
        fields: [
          {
            control: 'E1',
            role: row.role,
            origin: ctx.shop,
            depth: 0,
            postsTo: ctx.shop,
            form: 0,
            skipped: row.skipped,
          },
        ],
        total: null,
        challenge: null,
        blocked: null,
        picture: null,
        frames: [],
      },
      isAtEnd: null,
    });
  },
);
