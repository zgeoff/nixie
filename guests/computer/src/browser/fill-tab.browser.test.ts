import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ComputerReply, ComputerRequest } from '@heynixie/wire/computer';
import invariant from 'tiny-invariant';
import { makeStubDriver } from '../screen/make-stub-driver';
import { makeBrowserHandler } from './make-browser-handler';
import type { BrowserState } from './types';

async function setupTest() {
  const html = { headers: { 'Content-Type': 'text/html; charset=utf-8' } };
  const secret = 'Zq7-sample-password-41';

  const home = await mkdtemp(join(tmpdir(), 'fill-'));

  const key = join(home, 'key.pem');
  const cert = join(home, 'cert.pem');

  const generated = Bun.spawnSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -keyout ${key} -out ${cert} -days 1 -subj /CN=pages.test`.split(
      ' ',
    ),
    { stdout: 'ignore', stderr: 'ignore' },
  );

  expect(generated.exitCode).toBe(0);

  const tls = { key: Bun.file(key), cert: Bun.file(cert) };
  const posted: string[] = [];
  const refused: string[] = [];
  const driven: { state: BrowserState | null } = { state: null };
  const quote = Promise.withResolvers<void>();

  const otherSite = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    tls,
    routes: {
      '/password-frame': new Response(
        '<html><body><input type="password" name="pw" /></body></html>',
        html,
      ),
      '/session': {
        POST: async (request: Request) => {
          const body = await request.text();

          posted.push(body);

          return new Response('elsewhere', html);
        },
      },
    },
  });

  const cardFields = `<input name="n" autocomplete="cc-number" />
    <input name="e" autocomplete="cc-exp" /><input name="c" autocomplete="cc-csc" />`;

  const paymentSite = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    tls,
    routes: {
      '/card-frame': new Response(`<html><body>${cardFields}</body></html>`, html),
      '/bank': new Response('<html><body>Approve in your bank app</body></html>', html),
      '/number-frame': new Response(
        '<html><body><input name="n" autocomplete="cc-number" /></body></html>',
        html,
      ),
      '/expiry-frame': new Response(
        '<html><body><input name="e" autocomplete="cc-exp" /></body></html>',
        html,
      ),
      '/code-frame': new Response(
        '<html><body><input name="c" autocomplete="cc-csc" /></body></html>',
        html,
      ),
      '/nested-frame': new Response(
        '<html><body><iframe src="/card-frame"></iframe></body></html>',
        html,
      ),
    },
  });

  const paymentOrigin = `https://pay.test:${String(paymentSite.port)}`;
  const bankFrame = `const f = document.createElement('iframe'); f.src = '${paymentOrigin}/bank'; f.width = 300; f.height = 300; document.body.append(f);`;

  const site = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    tls,
    routes: {
      '/checkout': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post">${cardFields}<button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/pay-fetch': new Response(
        `<p>Order total: €8.00</p><form onsubmit="event.preventDefault();
        fetch('/refuse-payment', {method: 'POST', body: new FormData(this)}).catch(() => {});
        this.remove()">${cardFields}<button>Pay</button></form>`,
        html,
      ),
      '/pay-beacon': new Response(
        `<p>Order total: €8.00</p><form onsubmit="event.preventDefault();
        navigator.sendBeacon('/refuse-payment', new FormData(this)); this.remove()">
        ${cardFields}<button>Pay</button></form>`,
        html,
      ),
      '/pay-popup': new Response(
        `<p>Order total: €8.00</p><form target="_blank" action="/refuse-payment" method="post">
        ${cardFields}<button>Pay</button></form>`,
        html,
      ),
      '/pay-window': new Response(
        `<p>Order total: €8.00</p><form target="receipt" action="/refuse-payment" method="post"
        onsubmit="window.open('about:blank', 'receipt')">
        ${cardFields}<button>Pay</button></form>`,
        html,
      ),
      '/pay-frame': new Response(
        `<p>Order total: €8.00</p><iframe name="receipt"></iframe>
        <form target="receipt" action="/refuse-payment" method="post">
        ${cardFields}<button>Pay</button></form>`,
        html,
      ),
      '/login-xhr': new Response(
        `<form onsubmit="event.preventDefault(); const request = new XMLHttpRequest();
        request.open('POST', '/refuse-login'); request.send(new FormData(this)); this.remove()">
        <input type="password" name="password"><button>Sign in</button></form>`,
        html,
      ),
      '/other-tab': new Response(
        `<script>window.channel = new BroadcastChannel('receipts');
        channel.onmessage = () => fetch('/refuse-other').catch(() => {});</script>`,
        html,
      ),
      '/pay-with-image': new Response(
        `<p>Order total: €8.00</p><form onsubmit="event.preventDefault();
        new BroadcastChannel('receipts').postMessage('update');
        new Image().src = '/refuse-image'; this.remove()">
        ${cardFields}<button>Pay</button></form>`,
        html,
      ),
      '/no-total': new Response(
        `<html><title>Checkout</title><body><p>Thanks for shopping</p>
        <form action="/pay" method="post">${cardFields}<button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/dollar-total': new Response(
        `<html><title>Checkout</title><body><p>Order total: $8.00</p>
        <form action="/pay" method="post">${cardFields}<button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/changing': new Response(
        `<html><title>Checkout</title><body><p id="t">Order total: €8.00</p>
        <script>document.addEventListener("input", () => { document.getElementById("t").textContent = "Order total: €9.00"; });</script>
        <form action="/pay" method="post">${cardFields}<button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/enables-late': new Response(
        `<html><title>Checkout</title><body><p id="t">Order total: €8.00</p>
        <form action="/pay" method="post">
        <input name="n" autocomplete="cc-number" /><input name="e" autocomplete="cc-exp" />
        <input name="c" autocomplete="cc-csc" oninput="setTimeout(() => { document.getElementById('t').textContent = 'Order total: €9.00'; document.getElementById('b').disabled = false; }, 400)" />
        <button id="b" type="submit" disabled>Pay</button></form>
        <script>document.addEventListener('input', () => { document.getElementById('b').disabled = true; }, { once: true });</script></body></html>`,
        html,
      ),
      '/recalculates-at-click': new Response(
        `<html><title>Checkout</title><body><p id="t">Order total: €8.00</p>
        <form action="/pay" method="post">${cardFields}<button id="b" type="submit">Pay</button></form>
        <script>let isArmed = false;
        Object.defineProperty(window, '__nixieFill', { configurable: true, get: () => (isArmed ? 1 : undefined), set: () => {
          isArmed = true; const b = document.getElementById('b'); b.disabled = true;
          document.getElementById('t').textContent = 'Order total: €80.00';
          setTimeout(() => { b.disabled = false; }, 300);
        } });</script></body></html>`,
        html,
      ),
      '/reprices-each-arm': new Response(
        `<html><title>Checkout</title><body><p id="t">Order total: €8.00</p>
        <form action="/pay" method="post">${cardFields}<button type="submit">Pay</button><button type="submit">Pay now</button></form>
        <script>let totals = ['€80.00', '€800.00'];
        Object.defineProperty(window, '__nixieFill', { configurable: true, get: () => 1, set: () => {
          document.getElementById('t').textContent = 'Order total: ' + (totals.shift() ?? '€1.00');
        } });</script></body></html>`,
        html,
      ),
      '/redraws-at-click': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p><p id="s">Shipping: calculating</p>
        <form action="/pay" method="post">${cardFields}<button type="submit">Pay</button></form>
        <script>let isArmed = false; window.presses = 0;
        window.addEventListener('click', (event) => { if (event.target.closest('button')) window.presses += 1; }, true);
        Object.defineProperty(window, '__nixieFill', { configurable: true, get: () => (isArmed ? 1 : undefined), set: () => {
          if (!isArmed) { isArmed = true; document.getElementById('s').textContent = 'Shipping: €2.00'; }
        } });</script></body></html>`,
        html,
      ),
      '/recalculates-after-typing': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p><p id="s">Shipping: calculating</p>
        <form action="/pay" method="post">
        <input name="n" autocomplete="cc-number" /><input name="e" autocomplete="cc-exp" />
        <input name="c" autocomplete="cc-csc" oninput="fetch('/slow-quote').then(() => {
          document.getElementById('s').textContent = 'Shipping: €2.00'; document.querySelector('[name=q]').value = 'ready'; });
          setTimeout(() => fetch('/release-quote'), 600)" />
        <input type="hidden" name="q" value="pending" /><button type="submit">Pay</button></form></body></html>`,
        html,
      ),

      // the quote stays in flight until the page asks for its release
      '/slow-quote': async () => {
        await quote.promise;

        return new Response('quoted');
      },
      '/release-quote': () => {
        quote.resolve();

        return new Response('released');
      },
      '/disables-at-click': new Response(
        `<html><title>Checkout</title><body><p id="t">Order total: €8.00</p>
        <form action="/pay" method="post">${cardFields}<button id="b" type="submit">Pay</button></form>
        <script>let isArmed = false;
        Object.defineProperty(window, '__nixieFill', { configurable: true, get: () => (isArmed ? 1 : undefined), set: () => {
          isArmed = true; document.getElementById('b').disabled = true;
        } });</script></body></html>`,
        html,
      ),
      '/renames-first-when-marked': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post">
        <input name="n" autocomplete="cc-number" /><input name="e" autocomplete="cc-exp" /><input name="c" autocomplete="cc-csc" />
        <button type="submit">Pay</button></form>
        <script>const n = document.querySelector('[name=n]');
        new MutationObserver(() => { if (!n.hasAttribute('data-nixie-fill') || n.disabled) return; n.disabled = true;
          setTimeout(() => { n.setAttribute('autocomplete', 'name'); n.disabled = false; }, 300); })
          .observe(n, { attributes: true, attributeFilter: ['data-nixie-fill'] });</script></body></html>`,
        html,
      ),
      '/renames-while-disabled': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post">
        <input name="n" autocomplete="cc-number" oninput="const c = document.querySelector('[name=c]'); c.disabled = true; setTimeout(() => { c.setAttribute('autocomplete', 'name'); c.disabled = false; }, 300)" />
        <input name="e" autocomplete="cc-exp" /><input name="c" autocomplete="cc-csc" />
        <button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/enables-field-late': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post">
        <input name="n" autocomplete="cc-number" oninput="const c = document.querySelector('[name=c]'); c.disabled = true; setTimeout(() => { c.disabled = false; }, 300)" />
        <input name="e" autocomplete="cc-exp" /><input name="c" autocomplete="cc-csc" />
        <button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/renames-field': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post">
        <input name="n" autocomplete="cc-number" oninput="document.querySelector('[name=c]').setAttribute('autocomplete', 'name')" />
        <input name="e" autocomplete="cc-exp" /><input name="c" autocomplete="cc-csc" />
        <button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/unfillable-field': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post">
        <input name="n" autocomplete="cc-number" oninput="document.querySelector('[name=e]').type = 'checkbox'" />
        <input name="e" autocomplete="cc-exp" /><input name="c" autocomplete="cc-csc" />
        <button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/card-stays': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post" onsubmit="event.preventDefault()">${cardFields}<button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/bank-passes': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post" onsubmit="event.preventDefault(); ${bankFrame} setTimeout(() => f.remove(), 1000)">${cardFields}<button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/bank-stays': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post" onsubmit="event.preventDefault(); ${bankFrame}">${cardFields}<button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/bank-redirects': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post" onsubmit="event.preventDefault(); location.href = '${paymentOrigin}/bank'">${cardFields}<button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/decoy-expiry': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post" onsubmit="event.preventDefault()">
        <input name="n" autocomplete="cc-number" /><input name="c" autocomplete="cc-csc" />
        <input name="decoy" autocomplete="cc-exp" aria-hidden="true" tabindex="-1" style="position:absolute;left:-9999px;opacity:0" />
        <button type="submit">Pay</button></form>
        <iframe src="${paymentOrigin}/expiry-frame"></iframe></body></html>`,
        html,
      ),
      '/decoys-hidden': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post" onsubmit="event.preventDefault()">${cardFields}
        <div aria-hidden="true" style="height:0;overflow:hidden">
        <input name="dn" autocomplete="cc-number" /><input name="de" autocomplete="cc-exp" /><input name="dc" autocomplete="cc-csc" />
        </div><button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/split-frames': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <iframe src="${paymentOrigin}/number-frame"></iframe>
        <iframe src="${paymentOrigin}/expiry-frame"></iframe>
        <iframe src="${paymentOrigin}/code-frame"></iframe>
        <form action="/pay" method="post" onsubmit="event.preventDefault()">
        <button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/card-deep': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <iframe src="${paymentOrigin}/nested-frame"></iframe>
        <form action="/pay" method="post" onsubmit="event.preventDefault()">
        <button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/two-numbers': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <form action="/pay" method="post" onsubmit="event.preventDefault()">${cardFields}
        <input name="n2" autocomplete="cc-number" /><button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/card-framed': new Response(
        `<html><title>Checkout</title><body><p>Order total: €8.00</p>
        <iframe src="${paymentOrigin}/card-frame"></iframe>
        <form action="/pay" method="post" onsubmit="event.preventDefault()">
        <button type="submit">Pay</button></form></body></html>`,
        html,
      ),
      '/pay': {
        POST: async (request: Request) => {
          const body = await request.text();

          posted.push(body);

          return new Response(null, { status: 303, headers: { Location: '/paid' } });
        },
      },
      '/paid': new Response('<html><title>Paid</title><body>Thank you</body></html>', html),
      '/login': new Response(
        `<html><title>Sign in</title><body>
        <form action="/session" method="post">
          <label for="u">Email address</label><input id="u" name="login" type="text" />
          <input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/session': {
        POST: async (request: Request) => {
          const body = await request.text();

          posted.push(body);

          return new Response(null, { status: 303, headers: { Location: '/account' } });
        },
      },
      '/account': new Response(
        '<html><title>Account</title><body>Signed in as a member</body></html>',
        html,
      ),
      '/first-step': new Response(
        `<html><title>Step one</title><body>
        <form action="/second-step" method="get">
          <input type="email" name="who" /><button type="submit">Next</button>
        </form></body></html>`,
        html,
      ),
      '/second-step': new Response(
        `<html><title>Step two</title><body>
        <form action="/session" method="post"><input type="password" name="password" />
        <button type="submit">Sign in</button></form></body></html>`,
        html,
      ),
      '/first-step-framed': new Response(
        `<html><title>Step one</title><body>
        <form action="/second-step-framed" method="get">
          <input type="email" name="who" /><button type="submit">Next</button>
        </form></body></html>`,
        html,
      ),
      '/second-step-framed': new Response(
        '<html><title>Step two</title><body><iframe src="/same-origin-frame"></iframe></body></html>',
        html,
      ),
      '/same-origin-frame': new Response(
        '<html><body><input type="password" name="pw" /></body></html>',
        html,
      ),
      '/prefilled': new Response(
        `<html><title>Prefilled</title><body>
        <form action="/session" method="post"><input type="password" value="Zq7-sample-password-41" />
        <button type="submit">Sign in</button></form></body></html>`,
        html,
      ),
      '/stays': new Response(
        `<html><title>Stays</title><body>
        <form action="/session" method="post" onsubmit="event.preventDefault(); document.title = 'Rejected'">
          <input name="user" type="text" /><input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/vanishing': new Response(
        `<html><title>Vanishing</title><body>
        <script>
          const mark = Element.prototype.setAttribute;
          Element.prototype.setAttribute = function (name, value) {
            mark.call(this, name, value);
            if (name === 'data-nixie-fill' && value === '1') document.querySelector('button').remove();
          };
        </script>
        <form action="/session" method="post">
          <input name="user" type="text" /><input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/drops-after-first': new Response(
        `<html><title>Drops</title><body>
        <form action="/session" method="post">
          <input name="user" type="text" oninput="document.querySelector('button')?.remove()" />
          <input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/drops-after-password': new Response(
        `<html><title>Drops</title><body>
        <form action="/session" method="post">
          <input name="user" type="text" />
          <input type="password" name="password" oninput="document.querySelector('button')?.remove()" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/moves-after-first': new Response(
        `<html><title>Moves</title><body>
        <form action="/session" method="post">
          <input name="user" type="text" oninput="history.pushState(null, '', '/moved')" />
          <input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/frame-drops-after-first': new Response(
        `<html><title>Frame drops</title><body>
        <form action="/session" method="post">
          <input name="user" type="text" oninput="frames[0].document.querySelector('input').remove()" />
          <button type="submit">Sign in</button>
        </form>
        <iframe src="/same-origin-frame"></iframe></body></html>`,
        html,
      ),
      '/sign-up': new Response(
        `<html><title>Join</title><body>
        <form action="/session" method="post">
          <label for="e">Email address</label><input id="e" name="email" type="email" />
          <input type="password" name="pw1" autocomplete="new-password" />
          <input type="password" name="pw2" autocomplete="new-password" />
          <button type="submit">Join</button>
        </form></body></html>`,
        html,
      ),
      '/sign-in-only': new Response(
        `<html><title>Join</title><body>
        <form action="/session" method="post">
          <input name="email" type="email" />
          <button type="submit">Join</button>
        </form></body></html>`,
        html,
      ),
      '/change-password': new Response(
        `<html><title>Change</title><body>
        <form action="/session" method="post">
          <input type="password" name="old_password" />
          <input type="password" name="new_password" />
          <input type="password" name="confirm_password" />
          <button type="submit">Change</button>
        </form></body></html>`,
        html,
      ),
      '/reset': new Response(
        `<html><title>Reset</title><body>
        <form action="/session" method="post">
          <input type="password" name="pw1" />
          <input type="password" name="pw2" />
          <button type="submit">Reset</button>
        </form></body></html>`,
        html,
      ),
      '/sets-cookie': new Response('<html><title>Cookie</title><body>cookie</body></html>', {
        headers: { ...html.headers, 'Set-Cookie': 'session=abc; Path=/' },
      }),
      '/sets-parent-cookie': new Response('<html><title>Cookie</title><body>cookie</body></html>', {
        headers: { ...html.headers, 'Set-Cookie': 'wide=abc; Domain=pages.test; Path=/' },
      }),
      '/cross': new Response(
        `<html><title>Cross</title><body>
        <form action="https://other.test:${String(otherSite.port)}/session" method="post">
          <input name="user" type="text" /><input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/framed': new Response(
        `<html><title>Framed</title><body>
        <form action="/session" method="post" onsubmit="event.preventDefault()"><input name="user" type="text" />
        <button type="submit">Continue</button></form>
        <iframe src="https://other.test:${String(otherSite.port)}/password-frame"></iframe>
        </body></html>`,
        html,
      ),
    },
  });

  const handle = makeBrowserHandler({
    home,
    deniedRanges: [],
    timeZone: 'UTC',
    isHeadless: true,
    extraArgs: ['--ignore-certificate-errors'],
    bankCheck: { settleMs: 300, timeoutMs: 2500 },
    gate: {
      scan: (url) => {
        const path = new URL(url).pathname;

        if (path.startsWith('/refuse-')) {
          refused.push(path);

          return Promise.reject(new Error('the request was refused'));
        }

        return Promise.resolve();
      },
      scanText: () => Promise.resolve(),
      scanCookies: () => Promise.resolve(),
    },
    checkAddress: () => true,
    resolveHost: () => Promise.resolve(['127.0.0.1']),
    screen: {
      makeDriver: (state) => {
        driven.state = state;

        return makeStubDriver(state.tabs);
      },
      settleMs: 50,
    },
  });

  onTestFinished(async () => {
    await handle.stop();
    await site.stop(true);
    await otherSite.stop(true);
    await paymentSite.stop(true);

    await rm(home, { recursive: true, force: true });
  });

  const picked: { fill: string; origins: readonly string[] }[] = [];

  const send = (request: ComputerRequest): Promise<ComputerReply> =>
    handle(
      request,
      () => Promise.resolve(),
      () => Promise.resolve(),
      (fill, origins) => {
        picked.push({ fill, origins });

        return Promise.resolve();
      },
    );

  const sendCancelled = (request: ComputerRequest): Promise<ComputerReply> =>
    handle(
      request,
      () => Promise.resolve(),
      () => Promise.resolve(),
      () => Promise.reject(new Error('the card is locked')),
    );

  const open = async (path: string, host = 'pages.test') => {
    const url = `https://${host}:${String(site.port)}${path}`;

    const reply = await send({
      op: 'open',
      url,
      limits: {
        bodyBytes: 1_000_000,
        timeoutMs: 20_000,
        redirects: 5,
        textBytes: 20_000,
        imageBytes: 0,
      },
      deniedRanges: [],
    });

    if (reply.kind !== 'page') {
      throw new Error(`the page did not open: ${JSON.stringify(reply)}`);
    }

    const submit = /\[(?<id>E\d+) button/u.exec(reply.page.text)?.groups?.['id'] ?? 'E0';

    return { url, origin: new URL(url).origin, submit, tab: reply.tab };
  };

  const fillRequest = (page: Awaited<ReturnType<typeof open>>) => ({
    op: 'fill' as const,
    tab: page.tab,
    expectOrigin: page.origin,
    expectURL: page.url,
    fields: [
      { role: 'username' as const, value: 'nix@example.net' },
      { role: 'password' as const, value: secret },
    ],
    submit: { element: page.submit, expectTotal: null },
  });

  const card = { number: '4242424242424242', expiry: '12/30', code: '737' };

  const cardFillRequest = (
    page: Awaited<ReturnType<typeof open>>,
    overrides: { expectTotal?: string | null } = {},
  ): ComputerRequest => ({
    op: 'fill',
    tab: page.tab,
    expectOrigin: page.origin,
    expectURL: page.url,
    fields: [
      { role: 'card_number', value: card.number },
      { role: 'card_expiry', value: card.expiry },
      { role: 'card_code', value: card.code },
    ],
    submit: {
      element: page.submit,
      expectTotal: 'expectTotal' in overrides ? (overrides.expectTotal ?? null) : '8.00 EUR',
    },
  });

  // each control's value, read in the tab's own frames
  const readValues = async (): Promise<string[]> => {
    await send({ op: 'takeoverBegin' });

    const frames = driven.state?.tabs.get('t1')?.page.frames() ?? [];

    const values = await Promise.all(
      frames.map((frame) =>
        frame.evaluate(`[...document.querySelectorAll('input')].map((el) => el.value).join('|')`),
      ),
    );

    return values.map(String);
  };

  // how many clicks the page saw, which a page in this file counts in `window.presses`
  const readPresses = async (): Promise<unknown> => {
    await send({ op: 'takeoverBegin' });

    return driven.state?.tabs.get('t1')?.page.evaluate('window.presses');
  };

  return {
    send,
    sendCancelled,
    open,
    fillRequest,
    cardFillRequest,
    card,
    paymentOrigin,
    posted,
    refused,
    picked,
    readValues,
    readPresses,
    site,
    secret,
    driven,
  };
}

test.each(['/pay-fetch', '/pay-frame', '/pay-beacon', '/pay-popup', '/pay-window'])(
  'it leaves the payment unconfirmed when a request from %s is refused after filling',
  async (path) => {
    const ctx = await setupTest();
    const page = await ctx.open(path);
    const reply = await ctx.send(ctx.cardFillRequest(page));

    expect(ctx.refused).toStrictEqual(['/refuse-payment']);

    expect(reply).toStrictEqual({
      kind: 'fill-refused',
      ok: false,
      reason: 'failed',
      origin: page.origin,
      hasFilled: true,
      stoppedAt: 'after_click',
      report: null,
    });
  },
);

test('it reports a refused sign-in request after the page removes the password field', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login-xhr');
  const reply = await ctx.send(ctx.fillRequest(page));

  expect(ctx.refused).toStrictEqual(['/refuse-login']);

  expect(reply).toStrictEqual({
    kind: 'fill-refused',
    ok: false,
    reason: 'failed',
    origin: page.origin,
    hasFilled: true,
    stoppedAt: 'after_click',
    report: null,
  });
});

test('it ignores a refused image and another tab’s refused fetch during a card fill', async () => {
  const ctx = await setupTest();

  await ctx.open('/other-tab');

  const page = await ctx.open('/pay-with-image');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect(ctx.refused.toSorted()).toStrictEqual(['/refuse-image', '/refuse-other']);

  expect(reply).toStrictEqual({
    kind: 'filled',
    ok: true,
    origin: page.origin,
    page: { url: page.url, status: 200, title: '', text: 'Order total: €8.00', links: [] },
    filled: ['card_number', 'card_expiry', 'card_code'],
    isNavigated: false,
    hasPasswordField: false,
    hasCardField: false,
    pageTotal: '8.00 EUR',
    bankCheck: 'none',
    report: {
      url: page.url,
      frames: [{ origin: page.origin, isAllowed: true }],
      fields: [],
      error: null,
    },
  });
});

test('it fills the username and the password, presses submit and reads the page after', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');
  const reply = await ctx.send(ctx.fillRequest(page));

  expect(reply).toMatchObject({
    kind: 'filled',
    origin: page.origin,
    filled: ['email', 'password'],
    isNavigated: true,
    hasPasswordField: false,
    report: null,
    page: { url: `${page.origin}/account`, text: expect.stringContaining('Signed in') },
  });

  expect(ctx.posted).toStrictEqual([`login=nix%40example.net&password=${ctx.secret}`]);
});

test('it reports a password field on the page after a first step', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/first-step');
  const reply = await ctx.send(ctx.fillRequest(page));

  expect(reply).toMatchObject({
    kind: 'filled',
    filled: ['email'],
    isNavigated: true,
    hasPasswordField: true,
  });
});

test('it reports a password field in a frame of the same origin after a first step', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/first-step-framed');
  const reply = await ctx.send(ctx.fillRequest(page));

  expect(reply).toMatchObject({ kind: 'filled', isNavigated: true, hasPasswordField: true });
});

test('it leaves the value of a password field without a label out of the snapshot', async () => {
  const ctx = await setupTest();

  const reply = await ctx.send({
    op: 'open',
    url: `https://pages.test:${String(ctx.site.port)}/prefilled`,
    limits: {
      bodyBytes: 1_000_000,
      timeoutMs: 20_000,
      redirects: 5,
      textBytes: 20_000,
      imageBytes: 0,
    },
    deniedRanges: [],
  });

  invariant(reply.kind === 'page', 'the page opened');

  expect(reply.page.text).not.toContain(ctx.secret.slice(0, 8));
});

test('it returns a report when the page stays after the submit', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/stays');
  const reply = await ctx.send(ctx.fillRequest(page));

  expect(reply).toMatchObject({
    kind: 'filled',
    isNavigated: false,
    page: { title: 'Rejected' },
    report: { fields: [{ role: 'username' }, { role: 'password' }] },
  });
});

test('it never holds a value in the report of a page that stayed', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/stays');
  const reply = await ctx.send(ctx.fillRequest(page));

  const report = reply.kind === 'filled' ? reply.report : null;

  expect(JSON.stringify(report)).not.toContain(ctx.secret);
});

test('it fills nothing when the live origin is not the expected one', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    expectOrigin: 'https://elsewhere.test',
  });

  const values = await ctx.readValues();

  expect([reply, values, ctx.posted]).toStrictEqual([
    {
      kind: 'fill-refused',
      ok: false,
      reason: 'origin_mismatch',
      origin: page.origin,
      hasFilled: false,
      stoppedAt: 'checks',
      report: null,
    },
    ['|'],
    [],
  ]);
});

test('it fills nothing when the live address is not the expected one', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');
  const reply = await ctx.send({ ...ctx.fillRequest(page), expectURL: `${page.origin}/other` });
  const values = await ctx.readValues();

  expect([reply.kind === 'fill-refused' ? reply.reason : reply.kind, values]).toStrictEqual([
    'page_changed',
    ['|'],
  ]);
});

test('it fills nothing when the submit control lost its number', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    submit: { element: 'E99', expectTotal: null },
  });

  const values = await ctx.readValues();

  expect([reply.kind === 'fill-refused' ? reply.reason : reply.kind, values]).toStrictEqual([
    'stale_element',
    ['|'],
  ]);
});

test('it fills nothing when the submit control disappears after the fields were read', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/vanishing');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['stale_element', false], ['|'], []]);
});

test('it fills nothing more, and says it filled, when the submit control disappears during the fill', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/drops-after-first');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['stale_element', true], ['nix@example.net|'], []]);
});

test('it presses nothing, and says it filled, when the submit control disappears after the password was filled', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/drops-after-password');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['stale_element', true], [`nix@example.net|${ctx.secret}`], []]);
});

test('it fills nothing more, and says it filled, when the page moves during the fill', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/moves-after-first');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['page_changed', true], ['nix@example.net|'], []]);
});

test('it fills nothing more, and says it filled, when a marked control leaves its frame during the fill', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/frame-drops-after-first');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['stale_element', true], ['nix@example.net', ''], []]);
});

test('it fills nothing when the form posts to another origin', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/cross');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? reply.reason : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual(['cross_origin_submit', ['|'], []]);
});

test('it fills nothing when the password field sits in a frame of another origin', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/framed');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([reply.kind === 'fill-refused' ? reply.reason : reply.kind, values]).toStrictEqual([
    'no_field',
    ['', ''],
  ]);
});

test('it reports the frame of another origin as skipped', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/framed');

  const reply = await ctx.send({
    op: 'inspect',
    tab: page.tab,
    kind: 'password',
    isDump: false,
  });

  expect(reply).toMatchObject({
    kind: 'inspected',
    report: {
      frames: [{ isAllowed: true }, { isAllowed: false }],
      fields: [
        { role: 'username', skipped: null },
        { role: null, skipped: 'frame of another origin', type: 'password' },
      ],
    },
  });
});

test('it reads the live origin and address of a tab', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');
  const reply = await ctx.send({ op: 'origin', tab: page.tab });

  expect(reply).toStrictEqual({
    kind: 'origin',
    ok: true,
    origin: page.origin,
    url: page.url,
  });
});

test('it refuses a fill for a tab that is gone', async () => {
  const ctx = await setupTest();

  const reply = await ctx.send({
    op: 'fill',
    tab: 't9',
    expectOrigin: 'https://pages.test',
    expectURL: 'https://pages.test/',
    fields: [{ role: 'password', value: 'Zq7-sample-password-41' }],
    submit: { element: 'E1', expectTotal: null },
  });

  expect(reply).toStrictEqual({
    kind: 'fill-refused',
    ok: false,
    reason: 'tab_gone',
    origin: null,
    hasFilled: false,
    stoppedAt: 'checks',
    report: null,
  });
});

test('it fills the email and every new-password field of a sign-up page with one password', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-up');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    fields: [
      { role: 'username', value: 'nix@example.net' },
      { role: 'new_password', value: ctx.secret },
    ],
  });

  expect([reply.kind === 'filled' ? reply.filled : reply.kind, ctx.posted]).toStrictEqual([
    ['email', 'new_password'],
    [`email=nix%40example.net&pw1=${ctx.secret}&pw2=${ctx.secret}`],
  ]);
});

test('it refuses a sign-up with no_field when the page holds no new-password field', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-in-only');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    fields: [
      { role: 'username', value: 'nix@example.net' },
      { role: 'new_password', value: ctx.secret },
    ],
  });

  expect([reply.kind === 'fill-refused' ? reply.reason : reply.kind, ctx.posted]).toStrictEqual([
    'no_field',
    [],
  ]);
});

test('it fills the current password and every new one on a change-password page', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/change-password');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    fields: [
      { role: 'current_password', value: 'old-pass-9' },
      { role: 'new_password', value: ctx.secret },
    ],
  });

  expect([reply.kind === 'filled' ? reply.filled : reply.kind, ctx.posted]).toStrictEqual([
    ['current_password', 'new_password'],
    [`old_password=old-pass-9&new_password=${ctx.secret}&confirm_password=${ctx.secret}`],
  ]);
});

test('it fills the new passwords alone on a reset page that has no current-password field', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/reset');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    fields: [
      { role: 'current_password', value: 'old-pass-9' },
      { role: 'new_password', value: ctx.secret },
    ],
  });

  expect([reply.kind === 'filled' ? reply.filled : reply.kind, ctx.posted]).toStrictEqual([
    ['new_password'],
    [`pw1=${ctx.secret}&pw2=${ctx.secret}`],
  ]);
});

test('it returns a dump whose inputs read as dots and leaves the page unchanged', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/stays');

  await ctx.send(ctx.fillRequest(page));
  await ctx.send({ op: 'takeoverBegin' });

  const live = ctx.driven.state?.tabs.get('t1')?.page;

  invariant(live, 'the tab is open');

  await live.evaluate(`(() => {
    window.__mutations = 0;
    window.__watcher = new MutationObserver((records) => { window.__mutations += records.length; });
    window.__watcher.observe(document, { subtree: true, attributes: true, childList: true, characterData: true });
  })()`);

  const reply = await ctx.send({
    op: 'inspect',
    tab: page.tab,
    kind: 'password',
    isDump: true,
  });

  invariant(reply.kind === 'inspected' && reply.dump !== null, 'the guest took a dump');

  const mutations = await live.evaluate(
    `new Promise((resolve) => setTimeout(() => resolve(window.__mutations + window.__watcher.takeRecords().length), 50))`,
  );

  const files = new Map(
    reply.dump.files.map((file) => [file.name, Buffer.from(file.base64, 'base64').toString()]),
  );

  const text = [...files.entries()]
    .filter(([name]) => name !== 'screenshot.png')
    .map(([, content]) => content)
    .join('\n');

  expect([
    [...files.keys()].toSorted(),
    text.includes(ctx.secret),
    files.get('frame-0.html')?.includes('••••••••'),
    mutations,
    await ctx.readValues(),
  ]).toStrictEqual([
    [
      'console.txt',
      'frame-0.aria.txt',
      'frame-0.html',
      'page.mhtml',
      'report.json',
      'requests.txt',
      'screenshot.png',
    ],
    false,
    true,
    0,
    [`nix@example.net|${ctx.secret}`],
  ]);
});

test('it returns no dump when the request asks for none', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');

  const reply = await ctx.send({
    op: 'inspect',
    tab: page.tab,
    kind: 'password',
    isDump: false,
  });

  expect(reply).toMatchObject({ kind: 'inspected', dump: null });
});

test('it clears the cookies that an origin holds', async () => {
  const ctx = await setupTest();

  await ctx.open('/sets-cookie');
  await ctx.send({ op: 'takeoverBegin' });

  const state = ctx.driven.state;

  invariant(state, 'the browser started');

  const before = await state.context.cookies();

  const reply = await ctx.send({
    op: 'clearSite',
    origins: [`https://pages.test:${String(ctx.site.port)}`],
  });

  const after = await state.context.cookies();

  expect([before.map((cookie) => cookie.name), reply, after]).toStrictEqual([
    ['session'],
    { kind: 'cleared', ok: true },
    [],
  ]);
});

test('it clears a cookie that a parent domain holds for the origin', async () => {
  const ctx = await setupTest();

  await ctx.open('/sets-parent-cookie', 'www.pages.test');
  await ctx.send({ op: 'takeoverBegin' });

  const state = ctx.driven.state;

  invariant(state, 'the browser started');

  const before = await state.context.cookies();

  const reply = await ctx.send({
    op: 'clearSite',
    origins: [`https://www.pages.test:${String(ctx.site.port)}`],
  });

  const after = await state.context.cookies();

  expect([before.map((cookie) => cookie.name), reply, after]).toStrictEqual([
    ['wide'],
    { kind: 'cleared', ok: true },
    [],
  ]);
});

test('it reads the checkout total from the page', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');
  const reply = await ctx.send({ op: 'total', tab: page.tab });

  expect(reply).toStrictEqual({ kind: 'total', ok: true, pageTotal: '8.00 EUR' });
});

test('it reads a price in bare dollars as the dollar mark, which the declared currency names', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/dollar-total');
  const reply = await ctx.send({ op: 'total', tab: page.tab });

  expect(reply).toStrictEqual({ kind: 'total', ok: true, pageTotal: '8.00 $' });
});

test('it fills the card, clicks while the total matches and reports the total it read', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');
  const reply = await ctx.send(ctx.cardFillRequest(page, { expectTotal: '8.00 EUR' }));

  expect(reply).toMatchObject({
    kind: 'filled',
    filled: ['card_number', 'card_expiry', 'card_code'],
    isNavigated: true,
    hasCardField: false,
    pageTotal: '8.00 EUR',
    bankCheck: 'none',
    page: { text: expect.stringContaining('Thank you') },
  });

  expect(ctx.posted).toStrictEqual(['n=4242424242424242&e=12%2F30&c=737']);
});

test('it clicks with no total check when the call binds none', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/no-total');
  const reply = await ctx.send(ctx.cardFillRequest(page, { expectTotal: null }));

  expect(reply).toMatchObject({ kind: 'filled', pageTotal: null, isNavigated: true });
});

test('it refuses a total that appears after the call found none, and types nothing', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');
  const reply = await ctx.send(ctx.cardFillRequest(page, { expectTotal: null }));

  expect([reply, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'total_changed', hasFilled: false },
    ['||'],
  ]);
});

test('it refuses a total that changed after the fill as stopped before the press, clicks nothing and clears the card', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/changing');
  const reply = await ctx.send(ctx.cardFillRequest(page, { expectTotal: '8.00 EUR' }));

  expect([reply, ctx.posted, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'total_changed', hasFilled: true, stoppedAt: 'typing' },
    [],
    ['||'],
  ]);
});

test('it refuses a total that changed while the submit control was not yet ready to press', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/enables-late');
  const reply = await ctx.send(ctx.cardFillRequest(page, { expectTotal: '8.00 EUR' }));

  expect([reply, ctx.posted, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'total_changed', hasFilled: true },
    [],
    ['||'],
  ]);
});

test.each([
  { path: '/recalculates-at-click', reason: 'total_changed' },
  { path: '/disables-at-click', reason: 'stale_element' },
])('it submits nothing when the control goes disabled at the click on $path', async (row) => {
  const ctx = await setupTest();
  const page = await ctx.open(row.path);
  const reply = await ctx.send(ctx.cardFillRequest(page, { expectTotal: '8.00 EUR' }));

  expect([reply, ctx.posted, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: row.reason, hasFilled: true, stoppedAt: 'click' },
    [],
    ['||'],
  ]);
});

test('it presses once, and never again, when the page redraws other text at the click', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/redraws-at-click');
  const reply = await ctx.send(ctx.cardFillRequest(page, { expectTotal: '8.00 EUR' }));

  expect([reply, ctx.posted, await ctx.readPresses()]).toMatchObject([
    { kind: 'fill-refused', reason: 'stale_element', hasFilled: true, stoppedAt: 'click' },
    [],
    1,
  ]);
});

test('it waits for the page to finish recalculating after the card is typed before it presses', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/recalculates-after-typing');
  const reply = await ctx.send(ctx.cardFillRequest(page, { expectTotal: '8.00 EUR' }));

  expect([reply, ctx.posted]).toMatchObject([
    { kind: 'filled', isNavigated: true, pageTotal: '8.00 EUR' },
    ['n=4242424242424242&e=12%2F30&c=737&q=ready'],
  ]);
});

test('it lets a person press the control by hand after it refused a changed total', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/recalculates-at-click');

  await ctx.send(ctx.cardFillRequest(page, { expectTotal: '8.00 EUR' }));
  await ctx.send({ op: 'takeoverBegin' });
  await ctx.driven.state?.tabs.get(page.tab)?.page.locator('button').click();

  expect(ctx.posted).toStrictEqual(['n=&e=&c=']);
});

test('it guards a second payment on the same page that presses another control', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/reprices-each-arm');

  await ctx.send(ctx.cardFillRequest(page, { expectTotal: '8.00 EUR' }));

  const reply = await ctx.send(
    ctx.cardFillRequest({ ...page, submit: 'E5' }, { expectTotal: '80.00 EUR' }),
  );

  expect([reply, ctx.posted]).toMatchObject([
    { kind: 'fill-refused', reason: 'total_changed', hasFilled: true },
    [],
  ]);
});

test('it gives no card value to a field that stopped naming its card part while disabled', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/renames-while-disabled');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([reply, ctx.posted, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'stale_element', hasFilled: true, stoppedAt: 'typing' },
    [],
    ['||'],
  ]);
});

test('it reports a card fill as unfilled, stopped while typing, when its first field typed nothing', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/renames-first-when-marked');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([reply, ctx.posted, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'stale_element', hasFilled: false, stoppedAt: 'typing' },
    [],
    ['||'],
  ]);
});

test('it fills a card field that takes a value only after the one before it', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/enables-field-late');

  await ctx.send(ctx.cardFillRequest(page));

  expect(ctx.posted).toStrictEqual(['n=4242424242424242&e=12%2F30&c=737']);
});

test('it gives no card value to a field that stopped naming its card part', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/renames-field');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([reply, ctx.posted, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'stale_element', hasFilled: true },
    [],
    ['||'],
  ]);
});

test('it ends a card fill whose later field changed its type as a refusal while typing, with no click', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/unfillable-field');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([reply, ctx.posted]).toMatchObject([
    {
      kind: 'fill-refused',
      reason: 'stale_element',
      hasFilled: true,
      stoppedAt: 'typing',
      report: { error: null },
    },
    [],
  ]);
});

test('it reports the other origin a whole page moves to, with no wait for a check', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/bank-redirects');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect(reply).toMatchObject({
    kind: 'filled',
    bankCheck: 'none',
    origin: page.origin,
    page: { url: `${ctx.paymentOrigin}/bank` },
  });
});

test('it ends the hold on the tab once a refused fill clears the card', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/changing');

  await ctx.send(ctx.cardFillRequest(page, { expectTotal: '8.00 EUR' }));

  const reply = await ctx.send({ op: 'screenshot', tab: page.tab });

  expect(reply).toMatchObject({ kind: 'screenshot' });
});

test('it refuses a total that differs before it fills anything', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');
  const reply = await ctx.send(ctx.cardFillRequest(page, { expectTotal: '9.00 EUR' }));

  expect([reply, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'total_changed', hasFilled: false },
    ['||'],
  ]);
});

test('it fills the card into a frame that the page embeds directly, and says which origins it picked', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/card-framed');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([
    reply.kind,
    await ctx.readValues(),
    ctx.picked.map((pick) => pick.origins),
  ]).toStrictEqual([
    'filled',
    ['', `${ctx.card.number}|${ctx.card.expiry}|${ctx.card.code}`],
    [[page.origin, ctx.paymentOrigin]],
  ]);
});

test('it uses the real expiry field and skips a hidden decoy that names the same card part', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/decoy-expiry');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([reply.kind, await ctx.readValues()]).toStrictEqual([
    'filled',
    [`${ctx.card.number}|${ctx.card.code}|`, ctx.card.expiry],
  ]);
});

test('it skips decoys of every card part inside a zero-height parent that is hidden from assistive technology', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/decoys-hidden');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([reply.kind, await ctx.readValues()]).toStrictEqual([
    'filled',
    [`${ctx.card.number}|${ctx.card.expiry}|${ctx.card.code}|||`],
  ]);
});

test('it types each card part into its own frame when the parts sit in 3 sibling frames', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/split-frames');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([reply.kind, await ctx.readValues()]).toStrictEqual([
    'filled',
    ['', ctx.card.number, ctx.card.expiry, ctx.card.code],
  ]);
});

test('it refuses a card field in a frame nested deeper than the page embeds it, and types nothing', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/card-deep');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([reply, ctx.picked, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'no_field', hasFilled: false },
    [],
    ['', '', '||'],
  ]);
});

test('it refuses a card part that 2 visible fields name, and types nothing', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/two-numbers');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect([reply, ctx.picked, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'no_field', hasFilled: false },
    [],
    ['|||'],
  ]);
});

test('it types nothing when the server cancels the fill after the pick', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/checkout');
  const reply = await ctx.sendCancelled(ctx.cardFillRequest(page));

  expect([reply, await ctx.readValues()]).toMatchObject([
    { kind: 'fill-refused', reason: 'failed', hasFilled: false },
    ['||'],
  ]);
});

test('it refuses the picture of a tab, and any act on it, while the tab holds a filled card', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/card-stays');

  await ctx.send(ctx.cardFillRequest(page));

  const replies = await Promise.all([
    ctx.send({ op: 'screenshot', tab: page.tab }),
    ctx.send({ op: 'scroll', tab: page.tab, to: 'down' }),
    ctx.send({
      op: 'act',
      tab: page.tab,
      expectURL: page.url,
      acts: [{ kind: 'click', element: page.submit }],
      submit: false,
    }),
    ctx.send({ op: 'download', tab: page.tab, element: page.submit }),
    ctx.send({ op: 'desktopShot' }),
    ctx.send({ op: 'screenScroll', x: 10, y: 10, by: 1 }),
  ]);

  expect(
    replies.map((reply) => (reply.kind === 'failed' ? reply.reason : reply.kind)),
  ).toStrictEqual(Array.from({ length: 6 }, () => 'filled_tab'));
});

test('it still reads the page of a tab that holds a filled card, with no card value in it', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/card-stays');

  await ctx.send(ctx.cardFillRequest(page));

  const reply = await ctx.send({ op: 'read', tab: page.tab, mode: 'snapshot' });

  expect(reply).toMatchObject({ kind: 'page' });
  expect(JSON.stringify(reply)).not.toInclude(ctx.card.number);
});

test('it takes the dump of a card look with no screenshot and no card value', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/card-stays');

  await ctx.send(ctx.cardFillRequest(page));

  const reply = await ctx.send({
    op: 'inspect',
    tab: page.tab,
    kind: 'card',
    isDump: true,
  });

  const names =
    reply.kind === 'inspected' ? (reply.dump?.files.map((file) => file.name) ?? []) : [];

  const text = reply.kind === 'inspected' ? JSON.stringify(reply.dump) : '';

  expect([names.includes('screenshot.png'), text.includes(ctx.card.number)]).toStrictEqual([
    false,
    false,
  ]);
});

test('it waits for a bank check to end and reports that it passed', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/bank-passes');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect(reply).toMatchObject({ kind: 'filled', bankCheck: 'passed' });
});

test('it reports a bank check that stayed past the wait', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/bank-stays');
  const reply = await ctx.send(ctx.cardFillRequest(page));

  expect(reply).toMatchObject({ kind: 'filled', bankCheck: 'timeout' });
});
