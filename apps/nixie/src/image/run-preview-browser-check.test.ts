import { expect, test } from 'bun:test';
import { runPreviewBrowserCheck } from './run-preview-browser-check.ts';

test('it lists operations with the browser cookie and keeps it on the next page', async () => {
  const visits: boolean[] = [];
  const cookie = 'nixie_session=pressed-fern';

  const answerRequest = (request: Request): Response => {
    const path = new URL(request.url).pathname;

    const signedIn = request.headers.get('cookie') === cookie;

    if (path === '/rpc/operations/list' && signedIn && request.method === 'POST') {
      const operations = [
        'devices.list',
        'rules.list',
        'kernel.activity',
        'conversation.list',
        'conversation.create-thread',
        'conversation.read-thread',
        'conversation.send',
        'conversation.read',
      ];

      return Response.json({
        json: { operations: operations.map((operation) => ({ operation })) },
      });
    }

    if (path === '/assets/index-fern.js') {
      return new Response('document.title = "Fern";', {
        headers: { 'content-type': 'text/javascript;charset=utf-8' },
      });
    }

    if (path === '/assets/index-fern.css') {
      return new Response('body { color: green }', { headers: { 'content-type': 'text/css' } });
    }

    if (path !== '/' || request.headers.get('sec-fetch-dest') !== 'document') {
      return new Response(null, { status: 404 });
    }

    visits.push(signedIn);

    const headers: Record<string, string> = { 'content-type': 'text/html' };

    if (!signedIn) {
      headers['set-cookie'] = `${cookie}; Path=/; Secure; HttpOnly; SameSite=Lax`;
      headers['cache-control'] = 'private, no-store';
    }

    return new Response(
      `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/index-fern.js"></script>
      <link rel="stylesheet" crossorigin href="/assets/index-fern.css">
      </head><body><div id="root"></div></body></html>`,
      { headers },
    );
  };

  const send = (url: string, init: RequestInit) =>
    Promise.resolve(answerRequest(new Request(url, init)));

  const result = await runPreviewBrowserCheck('http://localhost', send);

  expect({ result, visits }).toStrictEqual({
    result: {
      pageFailures: [],
      browserOperations: [
        'devices.list',
        'rules.list',
        'kernel.activity',
        'conversation.list',
        'conversation.create-thread',
        'conversation.read-thread',
        'conversation.send',
        'conversation.read',
      ],
    },
    visits: [false, true],
  });
});

test('it fails when the proxy drops the enrolment cookie', async () => {
  const result = await runPreviewBrowserCheck('http://localhost', () =>
    Promise.resolve(new Response()),
  );

  expect(result).toStrictEqual({
    pageFailures: ['the preview served no session cookie on document navigation'],
  });
});

test('it reports a rejected browser cookie and still checks the page and next navigation', async () => {
  const cookie = 'nixie_session=fern';

  const send = (url: string, init: RequestInit) => {
    if (new URL(url).pathname === '/rpc/operations/list') {
      return Promise.resolve(new Response('private reply', { status: 401 }));
    }

    if (new Headers(init.headers).get('cookie') === cookie) {
      return Promise.resolve(new Response(null, { status: 403 }));
    }

    return Promise.resolve(
      new Response(null, {
        headers: { 'set-cookie': cookie, 'cache-control': 'no-store' },
      }),
    );
  };

  const result = await runPreviewBrowserCheck('http://localhost', send);

  expect(result).toStrictEqual({
    pageFailures: [
      'http://localhost did not serve the client root, module script and stylesheet',
      'the browser could not list operations with the preview session cookie (HTTP 401)',
      'the preview did not keep the browser signed in on the next navigation',
    ],
  });
});
