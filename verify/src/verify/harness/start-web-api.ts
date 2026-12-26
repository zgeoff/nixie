import { z } from 'zod';

export interface WebAPI {
  // Each origin of the web that the stand-in answers for, with its address on this machine.
  readonly standIns: Readonly<Record<string, string>>;
  readonly stop: () => Promise<void>;
}

// Two invented sites, the service that searches them and the site of the exchange rates. It says each
// request that reached it, so a check can see that a site was never asked. The search service refuses
// refused-key, asks limited-key to wait a minute, and takes any other key.
export function startWebAPI(onAsked: (address: string) => void): WebAPI {
  const startSite = (
    origin: string,
    answer: (request: Request) => Response | Promise<Response>,
  ) => {
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (request) => {
        const url = new URL(request.url);

        onAsked(`${origin}${url.pathname}`);

        return answer(request);
      },
    });

    return { origin, url: server.url.href, stop: () => server.stop(true) };
  };

  const sites = [
    startSite('https://tides.example', answerTides),
    startSite('https://harbour.example', () =>
      buildPage('Harbour office', '<p>The harbour office opens at 9.</p>'),
    ),
    startSite('https://kagi.com', answerSearch),
    startSite('https://api.frankfurter.dev', () =>
      Response.json({ base: 'USD', date: '2026-03-02', rates: { EUR: 0.8 } }),
    ),
  ];

  return {
    standIns: Object.fromEntries(sites.map((site) => [site.origin, site.url])),
    stop: async () => {
      await Promise.all(sites.map((site) => site.stop()));
    },
  };
}

// How long the slow page takes, so a check can do something else while nixie waits for it.
const SLOW_MS = 8000;

async function answerTides(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;

  if (path === '/away') {
    return new Response(null, {
      status: 302,
      headers: { location: 'https://harbour.example/hours' },
    });
  }

  if (path === '/slow') {
    await Bun.sleep(SLOW_MS);
  }

  return path === '/long' ? buildLongPage() : buildTidePage();
}

// more text than one part of a page holds, with the word neap near its end alone
function buildLongPage(): Response {
  const lines = Array.from({ length: 900 }, (_, index) =>
    index === 850
      ? '<p>The neap tide comes on the ninth.</p>'
      : `<p>On day ${String(index)} the water rose and fell as the table says.</p>`,
  );

  return buildPage('A year of tides', lines.join(''));
}

function buildPage(title: string, body: string): Response {
  return new Response(`<title>${title}</title><article><h1>${title}</h1>${body}</article>`, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

function buildTidePage(): Response {
  return buildPage(
    'Spring tides',
    '<p>High water is at 6. Ask the <a href="https://harbour.example/hours">harbour office</a>.</p>',
  );
}

const searchSchema = z.looseObject({ query: z.string() });

async function answerSearch(request: Request): Promise<Response> {
  if (request.headers.get('authorization') === 'Bearer refused-key') {
    return Response.json({ error: [{ message: 'Unauthorized' }] }, { status: 401 });
  }

  if (request.headers.get('authorization') === 'Bearer limited-key') {
    return Response.json(
      { error: [{ message: 'Slow down' }] },
      { status: 429, headers: { 'retry-after': '60' } },
    );
  }

  const sent: unknown = await request.json();

  const asked = searchSchema.parse(sent);

  const found = {
    title: `Spring tides, for ${asked.query}`,
    url: 'https://tides.example/spring',
    snippet: 'High water is at 6.',
  };

  return Response.json({ data: { search: [found] } });
}
