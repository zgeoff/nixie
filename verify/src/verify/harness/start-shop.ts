import { join } from 'node:path';
import { $ } from 'bun';
import { answerShopCheck } from './answer-shop-check.ts';
import { buildShopPage } from './build-shop-page.ts';
import { createShopAccounts } from './create-shop-accounts.ts';
import { createShopTill } from './create-shop-till.ts';

export interface Shop {
  readonly port: number;

  // where it answers over https, with a certificate of its own
  readonly securePort: number;
  readonly stop: () => Promise<void>;
}

// The site that the computer opens in a check: an order whose second step wants a person, a file to
// download, accounts, and a checkout. It keeps the accounts and the payments of this run, and an order
// only in the page's own fields. Its certificate goes into folder.
export async function startShop(folder: string): Promise<Shop> {
  const key = join(folder, 'shop-key.pem');
  const cert = join(folder, 'shop-cert.pem');
  const names = 'subjectAltName=DNS:tide-shop.example,DNS:tide-signin.example,IP:127.0.0.1';

  await $`openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout ${key} -out ${cert} -days 30 -subj /CN=tide-shop.example -addext ${names}`.quiet();

  const accounts = createShopAccounts();
  const till = createShopTill();

  const answer = async (
    request: Request,
    server: Pick<Bun.Server<undefined>, 'timeout'>,
  ): Promise<Response> => {
    // a payment that the shop never answers stays open
    server.timeout(request, 0);

    const check = await answerShopCheck(request);

    if (check !== null) {
      return check;
    }

    const paid = await till.answer(request);

    if (paid !== null) {
      return paid;
    }

    const account = await accounts.answer(request);

    return account ?? answerShopper(request);
  };

  const answerSecure = (request: Request, server: Bun.Server<undefined>) => {
    const url = new URL(request.url);

    if (url.pathname === '/live-socket' && url.hostname !== 'tide-signin.example') {
      return server.upgrade(request)
        ? undefined
        : new Response('Open a live connection here.', { status: 400 });
    }

    return answer(request, server);
  };

  const plain = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answer });

  const secure = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    fetch: answerSecure,
    websocket: { open: sendLiveReceipt },
  });

  return {
    port: plain.port ?? 0,
    securePort: secure.port ?? 0,
    stop: async () => {
      await Promise.all([plain.stop(true), secure.stop(true)]);
    },
  };
}

const HOME = `<title>Tide shop</title>
<h1>Order a tide table</h1>
<form action="/confirm" method="post">
  <p><label>Name <input name="name"></label></p>
  <p><label>Harbour <select name="harbour"><option>Reef Bay</option><option>Gull Point</option></select></label></p>
  <p><label><input type="checkbox" name="gift"> It is a gift</label></p>
  <button>Continue</button>
</form>
<p><a href="/about">About the shop</a></p>`;

const ABOUT = `<title>About the tide shop</title>
<h1>About the shop</h1>
<p>We print tide tables for small harbours.</p>
<p><a href="/tides.csv" download>Download this week's tides</a></p>`;

const TIDES = 'day,high water\nMonday,06:12\nTuesday,07:03\n';

async function answerShopper(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;

  if (path === '/') {
    return buildShopPage(HOME);
  }

  if (path === '/about') {
    return buildShopPage(ABOUT);
  }

  if (path === '/tides.csv') {
    return new Response(TIDES, { headers: { 'Content-Type': 'text/csv' } });
  }

  if (request.method === 'POST' && (path === '/confirm' || path === '/order')) {
    const text = await request.text();

    const form = new URLSearchParams(text);

    const page = path === '/confirm' ? renderConfirm(form, null) : renderOrder(form);

    return buildShopPage(page);
  }

  return new Response('no such page', { status: 404 });
}

function renderConfirm(form: URLSearchParams, problem: string | null): string {
  const kept = ['name', 'harbour'].map(
    (field) =>
      `<input type="hidden" name="${field}" value="${Bun.escapeHTML(form.get(field) ?? '')}">`,
  );

  return `<title>One more step</title>
<h1>Are you a person?</h1>
${problem === null ? '' : `<p>${problem}</p>`}
<form action="/order" method="post">${kept.join('')}
  <p><label>Type the word gull backwards <input name="word" autofocus></label></p>
  <button>Place the order</button>
</form>`;
}

function renderOrder(form: URLSearchParams): string {
  if (form.get('word')?.trim().toLowerCase() !== 'llug') {
    return renderConfirm(form, 'That is not the word.');
  }

  return `<title>Order placed</title>
<h1>Thank you, ${Bun.escapeHTML(form.get('name') ?? '')}</h1>
<p>The tide table for ${Bun.escapeHTML(form.get('harbour') ?? '')} is on its way.</p>`;
}

function sendLiveReceipt(socket: Bun.ServerWebSocket<undefined>): void {
  socket.send('Live connection received.');
  socket.close();
}
