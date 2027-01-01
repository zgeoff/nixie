import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerTestCleanup } from '@zgeoff/testing';
import { $ } from 'bun';

interface ArrivedRequest {
  // the method, the host with no port, the path and the query, such as GET shop.example/cart?step=2
  readonly line: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface TestSite {
  readonly port: number;
  readonly plainPort: number;

  // each request that reached the site, in order, without the browser's own icon requests
  readonly arrived: ArrivedRequest[];
  readonly readLines: () => string[];
}

export type TestPage = (request: Request, port: number) => Response | Promise<Response>;

// Pages by path. A function gets the request and the port that the site's names answer on.
export type TestPages = Readonly<Record<string, string | TestPage>>;

// A site that answers under any name with a certificate of its own, and keeps what reaches it.
export async function startTestSite(pages: TestPages): Promise<TestSite> {
  const folder = await mkdtemp(join(tmpdir(), 'test-site-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const key = join(folder, 'key.pem');
  const cert = join(folder, 'cert.pem');

  await $`openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout ${key} -out ${cert} -days 1 -subj /CN=shop.example`.quiet();

  const arrived: ArrivedRequest[] = [];

  const answer = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);

    if (url.pathname === '/favicon.ico') {
      return new Response(null, { status: 404 });
    }

    arrived.push({
      line: `${request.method} ${url.hostname}${url.pathname}${url.search}`,
      url: request.url,
      headers: Object.fromEntries(request.headers),
      body: await request.clone().text(),
    });

    const page = pages[url.pathname];

    if (page === undefined) {
      return new Response('no such page', { status: 404 });
    }

    return typeof page === 'string'
      ? new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      : page(request, Number(url.port));
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    fetch: answer,
  });

  registerTestCleanup(() => server.stop(true));

  const plain = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answer });

  registerTestCleanup(() => plain.stop(true));

  return {
    port: server.port ?? 0,
    plainPort: plain.port ?? 0,
    arrived,
    readLines: () => arrived.map((request) => request.line),
  };
}
