import { expect, onTestFinished, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { runPreviewBrowserCheck } from '../apps/nixie/src/image/run-preview-browser-check.ts';
import { runPreviewModelCheck } from '../apps/nixie/src/image/run-preview-model-check.ts';
import { createGateway } from './model-gateway/create-gateway.ts';
import { parseConfig } from './model-gateway/parse-config.ts';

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
        'tasks.list',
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

    const headers = new Headers({ 'content-type': 'text/html' });

    if (!signedIn) {
      headers.set('set-cookie', `${cookie}; Path=/; Secure; HttpOnly; SameSite=Lax`);
      headers.set('cache-control', 'private, no-store');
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

  const failures = await runPreviewBrowserCheck('http://localhost', send);

  expect({ failures, visits }).toStrictEqual({ failures: [], visits: [false, true] });
});

test('it fails when the proxy drops the enrolment cookie', async () => {
  const failures = await runPreviewBrowserCheck('http://localhost', () =>
    Promise.resolve(new Response()),
  );

  expect(failures).toStrictEqual(['the preview served no session cookie on document navigation']);
});

test('it reaches the messages route without forwarding a model call', async () => {
  const settings = readFileSync(join(import.meta.dir, 'model-gateway/config.yaml'), 'utf8');
  const config = parseConfig(settings);
  const store = join(createTempDir('preview-route').path, 'count.json');
  const calls: string[] = [];

  const gateway = createGateway(
    { ...config, store },
    (url) => {
      calls.push(url);

      return Promise.resolve(new Response(null, { status: 503 }));
    },
    Date.now,
  );

  onTestFinished(gateway.stop);

  const env = { NIXIE_MODEL_BASE_URL: 'http://127.0.0.1:8082/preview', NIXIE_MODEL: config.model };

  const compose: unknown = Bun.YAML.parse(
    readFileSync(join(import.meta.dir, 'compose.yaml'), 'utf8'),
  );

  await runPreviewModelCheck(env, (url, init) => gateway.answer(new Request(url, init)));

  expect(compose).toMatchObject({ services: { nixie: { environment: env } } });
  expect(calls).toStrictEqual([]);
});

test.each([200, 400, 404])(
  'it rejects an unrelated gateway reply with status %i',
  async (status) => {
    const env = { NIXIE_MODEL_BASE_URL: 'http://127.0.0.1:8082/preview', NIXIE_MODEL: 'fern' };

    const send = () =>
      Promise.resolve(
        Response.json(
          { error: { type: 'invalid_request_error', message: 'wrong model' } },
          { status },
        ),
      );

    await expect(runPreviewModelCheck(env, send)).rejects.toThrow('expected the gateway');
  },
);
