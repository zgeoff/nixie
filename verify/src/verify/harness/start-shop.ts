export interface Shop {
  readonly port: number;
  readonly stop: () => Promise<void>;
}

// The site that the computer opens in a check: an order whose second step wants a person, and a file
// to download. It keeps nothing but the orders of this run, in the page's own fields.
export function startShop(): Shop {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerShopper });

  return { port: server.port ?? 0, stop: () => server.stop(true) };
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
    return buildPage(HOME);
  }

  if (path === '/about') {
    return buildPage(ABOUT);
  }

  if (path === '/tides.csv') {
    return new Response(TIDES, { headers: { 'Content-Type': 'text/csv' } });
  }

  if (request.method === 'POST' && (path === '/confirm' || path === '/order')) {
    const text = await request.text();

    const form = new URLSearchParams(text);

    const page = path === '/confirm' ? renderConfirm(form, null) : renderOrder(form);

    return buildPage(page);
  }

  return new Response('no such page', { status: 404 });
}

function buildPage(body: string): Response {
  return new Response(`<!doctype html><html lang="en"><body>${body}</body></html>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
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
