import { expect, test } from 'bun:test';
import { readClientPage } from './read-client-page.ts';

test('it rejects an empty shell even with an inline theme script', async () => {
  const page = new Response('<script>document.title="Fern"</script><div id="root"></div>');

  const failures = await readClientPage('http://localhost', page, fetch);

  expect(failures).toStrictEqual([
    'http://localhost did not serve the client root, module script and stylesheet',
  ]);
});

test.each([
  { name: 'missing', status: 404, type: 'text/javascript', content: 'missing' },
  { name: 'an HTML fallback', status: 200, type: 'text/html', content: '<html></html>' },
  { name: 'empty', status: 200, type: 'text/javascript', content: '' },
])('it rejects a module that is $name', async (row) => {
  const page = new Response(`<script type="module" crossorigin src="/assets/index-fern.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-fern.css">
    <div id="root"></div>`);

  const send = (url: string) => {
    const reply = url.endsWith('.css')
      ? new Response('body { color: green }', { headers: { 'content-type': 'text/css' } })
      : new Response(row.content, { status: row.status, headers: { 'content-type': row.type } });

    return Promise.resolve(reply);
  };

  const failures = await readClientPage('http://localhost', page, send);

  expect(failures).toStrictEqual(['missing or invalid client asset /assets/index-fern.js']);
});

test('it checks the stylesheet and refuses an off-origin script without fetching it', async () => {
  const page =
    new Response(`<script type="module" src="https://example.invalid/assets/index.js"></script>
    <link rel="stylesheet" href="/assets/index.css"><div id="root"></div>`);

  const requests: string[] = [];

  const send = (url: string) => {
    requests.push(url);

    return Promise.resolve(new Response(null, { status: 404 }));
  };

  const failures = await readClientPage('http://localhost', page, send);

  expect(requests).toStrictEqual(['http://localhost/assets/index.css']);

  expect(failures).toStrictEqual([
    'the client references an asset outside its assets folder',
    'missing or invalid client asset /assets/index.css',
  ]);
});
