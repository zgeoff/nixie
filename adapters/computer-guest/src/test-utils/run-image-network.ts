import { createServer } from 'node:http';

// The network of a test's computer, which runs inside its container: a proxy on both ports that the
// guest's requests leave by, whose one site answers under every name. It uses nothing outside the
// runtime, because the container holds no package.
const arrived: string[] = [];
const scanned: string[] = [];

const PAGES: Readonly<Record<string, string>> = {
  '/': '<title>Garden</title><h1>Seeds for spring</h1><button onclick="document.title=\'Pressed\'">Press</button>',
  '/other': '<title>Shed</title><h1>Tools</h1>',
  '/list': '<title>List</title><a href="/other" download="tools.html">Save</a>',
  '/keep':
    '<title>Keep</title><script>document.cookie = "bed=north; max-age=9999; path=/"</script><p>Kept</p>',
  '/type':
    '<title>Type</title><textarea aria-label="Note" style="position: fixed; inset: 0; width: 100%"></textarea>',
};

for (const port of [8902, 8903]) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://proxy.example');

    if (port === 8903 && request.method === 'POST' && url.pathname === '/scan') {
      const chunks: Buffer[] = [];

      request.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });

      request.on('end', () => {
        scanned.push(Buffer.concat(chunks).toString('utf8'));
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ rule: null }));
      });

      return;
    }

    if (url.hostname === 'proxy.example') {
      response.end(JSON.stringify({ arrived, scanned }));

      return;
    }

    if (url.pathname !== '/favicon.ico') {
      arrived.push(`${String(port)} ${url.href} ${request.headers.cookie ?? ''}`.trim());
    }

    const page = PAGES[url.pathname];

    response.statusCode = page === undefined ? 404 : 200;

    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(page ?? 'no such page');
  });

  server.listen(port, '127.0.0.1');
}
