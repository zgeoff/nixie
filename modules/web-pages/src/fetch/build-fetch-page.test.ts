import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startWebHost } from '../test-utils/start-web-host.ts';

test('it returns the text of a page, and its links as IDs', async () => {
  const ctx = await startWebHost();

  ctx.writePage(
    'https://tides.test/spring',
    'See [neap](https://tides.test/neap) and [boats](https://boats.test/hire/kayaks).',
  );

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: expect.any(Array),
    value: {
      url: 'https://tides.test/spring',
      status: 200,
      contentType: 'text/html',
      pageID: expect.any(String),
      part: 1,
      parts: 1,
      text: 'See neap [L1] and boats [L2 · boats.test/hire/kayaks].',
      isTruncated: false,
      isCached: false,
      blocked: null,
    },
  });
});

test.each(['L2', '[L2 · boats.test/hire/kayaks]'])(
  'it opens the link %s of a page',
  async (linkID) => {
    const ctx = await startWebHost();

    ctx.writePage(
      'https://tides.test/spring',
      'See [neap](https://tides.test/neap) and [boats](https://boats.test/hire/kayaks).',
    );

    ctx.writePage('https://boats.test/hire/kayaks', 'Kayaks by the hour.');

    await ctx.fetch({ url: 'https://tides.test/spring' });

    const result = await ctx.fetch({ linkID });

    expect(result).toMatchObject({
      kind: 'done',
      value: { url: 'https://boats.test/hire/kayaks', text: 'Kayaks by the hour.' },
    });
  },
);

test('it gives a link the same ID on a second page', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/a', '[neap](https://tides.test/neap)');

  ctx.writePage(
    'https://tides.test/b',
    '[moon](https://tides.test/moon) [neap](https://tides.test/neap)',
  );

  await ctx.fetch({ url: 'https://tides.test/a' });

  const result = await ctx.fetch({ url: 'https://tides.test/b' });

  expect(result).toMatchObject({ value: { text: 'moon [L2] neap [L1]' } });
});

test('it reads each page in a sandbox of its own, and keeps none', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/a', 'Spring');
  ctx.writePage('https://tides.test/b', 'Neap');

  await ctx.fetch({ url: 'https://tides.test/a' });
  await ctx.fetch({ url: 'https://tides.test/b' });

  const held = await ctx.listHeldSandboxes();

  expect({ opened: new Set(ctx.opened).size, held }).toStrictEqual({ opened: 2, held: [] });
});

test('it answers from the stored copy for 5 minutes, by the URL asked for or the one where it ended', async () => {
  const ctx = await startWebHost();

  ctx.writeRedirect('https://tides.test/old', 'https://tides.test/new');
  ctx.writePage('https://tides.test/new', 'High at 6.');

  await ctx.fetch({ url: 'https://tides.test/old' });
  await ctx.advance(299_000);

  const byAsked = await ctx.fetch({ url: 'https://tides.test/old' });
  const byFinal = await ctx.fetch({ url: 'https://tides.test/new' });

  expect([byAsked, byFinal, ctx.requests.length]).toMatchObject([
    { value: { isCached: true, text: 'High at 6.' } },
    { value: { isCached: true, text: 'High at 6.' } },
    2,
  ]);
});

test.each([
  ['after 5 minutes', 300_001, {}],
  ['when it is asked for a fresh one', 1000, { fresh: true }],
])('it fetches a page again %s', async (_, waitMs, options) => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  await ctx.fetch({ url: 'https://tides.test/spring' });
  await ctx.advance(waitMs);

  const result = await ctx.fetch({ url: 'https://tides.test/spring', ...options });

  expect([result, ctx.requests.length]).toMatchObject([{ value: { isCached: false } }, 2]);
});

test('it keeps the text of a page that was not found, and fetches it again the next time', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/gone', 'Nothing here.', { status: 404 });

  const first = await ctx.fetch({ url: 'https://tides.test/gone' });

  await ctx.fetch({ url: 'https://tides.test/gone' });

  expect([first, ctx.requests.length]).toMatchObject([
    { value: { status: 404, text: 'Nothing here.' } },
    2,
  ]);
});

test('it reads another part of a page by its ID, with no new request', async () => {
  const ctx = await startWebHost({ settings: { partBytes: 20 } });

  ctx.writePage('https://tides.test/long', 'High water at six.\nLow water at noon.');

  await ctx.fetch({ url: 'https://tides.test/long' });

  const pageID = await ctx.readNewestPageID();
  const result = await ctx.fetch({ pageID, part: 2 });

  expect([result, ctx.requests.length]).toMatchObject([
    { value: { pageID, part: 2, parts: 2, text: 'Low water at noon.', isCached: false } },
    1,
  ]);
});

test('it finds a text in a page, and returns the part that holds it', async () => {
  const ctx = await startWebHost({ settings: { partBytes: 20 } });

  ctx.writePage('https://tides.test/long', 'High water at six.\nLow water at noon.');

  const result = await ctx.fetch({ url: 'https://tides.test/long', find: 'NOON' });

  expect(result).toMatchObject({
    value: {
      part: 2,
      text: 'Low water at noon.',
      matches: [{ part: 2, snippet: expect.stringContaining('noon') }],
    },
  });
});

test.each([
  [{ part: 9 }, { kind: 'no-part', parts: 1 }],
  [{ find: 'surf' }, { kind: 'no-match', parts: 1 }],
])('it names the page it fetched when %p is not in it', async (view, refusal) => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  const result = await ctx.fetch({ url: 'https://tides.test/spring', ...view });
  const pageID = await ctx.readNewestPageID();

  expect(result).toMatchObject({ kind: 'refused', refusal: { ...refusal, pageID } });
});

test('it never goes to a site that a rule denies, also behind a redirect in another form', async () => {
  const ctx = await startWebHost();

  ctx.state.denied.set('shut.test', 'deny');
  ctx.writeRedirect('https://tides.test/spring', 'HTTPS://SHUT.Test:443/in');

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect([result, ctx.requests]).toMatchObject([
    {
      kind: 'refused',
      refusal: {
        kind: 'refused',
        host: 'shut.test',
        reason: 'tides.test redirected to shut.test, where nixie may not go: a rule of the test',
      },
    },
    ['https://tides.test/spring'],
  ]);
});

test('it asks the rules about a site however its host is written', async () => {
  const ctx = await startWebHost();

  ctx.state.denied.set('shut.test', 'deny');

  const result = await ctx.fetch({ url: 'https://%53hut.TEST/in' });

  expect([result, ctx.requests]).toMatchObject([{ kind: 'denied' }, []]);
});

test('it says to fetch a site by itself when a rule asks about it behind a redirect', async () => {
  const ctx = await startWebHost();

  ctx.state.denied.set('quay.test', 'ask');
  ctx.writeRedirect('https://tides.test/spring', 'https://quay.test/in');

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect([result, ctx.requests.length]).toMatchObject([
    {
      refusal: {
        host: 'quay.test',
        reason:
          'tides.test redirected to quay.test, where nixie has to ask first. To ask, fetch quay.test itself.',
      },
    },
    1,
  ]);
});

test.each([
  ['after more than 5 redirects', '/round', 'the page redirected more than 5 times', 6],
  [
    'at a redirect to a file',
    'file:///etc/passwd',
    expect.stringContaining('tides.test redirected'),
    1,
  ],
])('it stops %s', async (_, target, reason, count) => {
  const ctx = await startWebHost();

  ctx.writeRedirect('https://tides.test/round', target);

  const result = await ctx.fetch({ url: 'https://tides.test/round' });

  expect([result, ctx.requests.length]).toMatchObject([
    { refusal: { kind: 'failed', reason } },
    count,
  ]);
});

test('it refuses a URL that holds a secret before it is sent, and names no part of it', async () => {
  const ctx = await startWebHost();
  const result = await ctx.fetch({ url: 'https://tides.test/?key=hush' });

  expect([result, ctx.requests]).toMatchObject([
    {
      refusal: {
        kind: 'refused',
        reason: 'the address holds a secret (a kept secret), so nixie did not fetch it',
      },
    },
    [],
  ]);
});

test('it finds a secret in the form of the URL that it would send', async () => {
  const ctx = await startWebHost();

  // A URL drops the tab, so the secret is whole in what goes out.
  const result = await ctx.fetch({ url: 'https://tides.test/?key=hu\tsh' });

  expect([result, ctx.requests]).toMatchObject([{ refusal: { kind: 'refused' } }, []]);
});

test('it finds a secret in a URL after removing the trailing dot from its host', async () => {
  const ctx = await startWebHost({
    scanText: (text) => (text.includes('tides.test/spring') ? { rule: 'kept' } : null),
  });

  const result = await ctx.fetch({ url: 'https://tides.test./spring' });

  expect([result, ctx.requests]).toMatchObject([{ refusal: { kind: 'refused' } }, []]);
});

test.each([
  ['user name', 'https://hush@tides.test/spring'],
  ['password', 'https://gate:hush@tides.test/spring'],
  ['user name with a tab inside', 'https://hu\tsh@tides.test/spring'],
])('it refuses a URL that holds a secret as its %s, and sends nothing', async (_, url) => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  const result = await ctx.fetch({ url });

  expect([result, ctx.requests]).toMatchObject([
    {
      refusal: {
        kind: 'refused',
        reason: 'the address holds a secret (a kept secret), so nixie did not fetch it',
      },
    },
    [],
  ]);
});

test('it goes to a URL that the user typed with a secret as its login', async () => {
  const ctx = await startWebHost();

  ctx.state.typed.add('https://hush@tides.test/spring');
  ctx.writePage('https://tides.test/spring', 'High at 6.');

  const result = await ctx.fetch({ url: 'https://hush@tides.test/spring' });

  expect([result, ctx.requests]).toMatchObject([
    { value: { text: 'High at 6.' } },
    ['https://tides.test/spring'],
  ]);
});

test('it goes to a URL with a secret that the user typed, and where that redirects', async () => {
  const ctx = await startWebHost();

  ctx.state.typed.add('https://tides.test/?key=hush');
  ctx.writeRedirect('https://tides.test/?key=hush', 'https://tides.test/in?key=hush');
  ctx.writePage('https://tides.test/in?key=hush', 'Your key hush works.');

  const result = await ctx.fetch({ url: 'https://tides.test/?key=hush' });

  expect(result).toMatchObject({
    value: { url: 'https://tides.test/in?key=[cut]', text: 'Your key [cut] works.' },
  });
});

test('it never follows a redirect to an address with a secret that nobody typed', async () => {
  const ctx = await startWebHost();

  ctx.writeRedirect('https://tides.test/spring', 'https://quay.test/?key=hush');

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect([result, ctx.requests.length]).toMatchObject([
    {
      refusal: {
        reason:
          'tides.test redirected to an address that holds a secret (a kept secret), so nixie did not fetch it',
      },
    },
    1,
  ]);
});

test.each([
  ['user name', 'https://hush@quay.test/in'],
  ['password', 'https://gate:hush@quay.test/in'],
])('it never follows a redirect to an address with a secret as its %s', async (_, target) => {
  const ctx = await startWebHost();

  ctx.writeRedirect('https://tides.test/spring', target);
  ctx.writePage('https://quay.test/in', 'High at 6.');

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect([result, ctx.requests]).toMatchObject([
    {
      refusal: {
        kind: 'refused',
        reason:
          'tides.test redirected to an address that holds a secret (a kept secret), so nixie did not fetch it',
      },
    },
    ['https://tides.test/spring'],
  ]);
});

test('it tries an http URL over https first', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  await ctx.fetch({ url: 'http://tides.test/spring' });

  expect(ctx.requests).toStrictEqual(['https://tides.test/spring']);
});

test('it fetches an http URL over http when no https connection opens', async () => {
  const ctx = await startWebHost();

  ctx.state.closed.add('https://tides.test');
  ctx.writePage('http://tides.test/spring', 'High at 6.');

  const result = await ctx.fetch({ url: 'http://tides.test/spring' });

  expect([result, ctx.requests]).toMatchObject([
    { value: { url: 'http://tides.test/spring', text: 'High at 6.' } },
    ['http://tides.test/spring'],
  ]);
});

test('it follows a redirect to an http URL over http, with no https try first', async () => {
  const ctx = await startWebHost();

  ctx.writeRedirect('https://tides.test/spring', 'http://quay.test/spring');
  ctx.writePage('http://quay.test/spring', 'High at 6.');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  expect(ctx.requests).toStrictEqual(['https://tides.test/spring', 'http://quay.test/spring']);
});

test('it names nixie to the site, and asks for Markdown, then HTML, then plain text', async () => {
  const ctx = await startWebHost();

  const sent: Record<string, string>[] = [];

  ctx.writeSite('https://tides.test/spring', (request) => {
    sent.push(Object.fromEntries(request.headers));

    return new Response('High at 6.', { headers: { 'content-type': 'text/plain' } });
  });

  await ctx.fetch({ url: 'https://tides.test/spring' });

  expect(sent).toStrictEqual([
    {
      'user-agent': expect.stringContaining('nixie'),
      accept: expect.stringMatching(/^text\/markdown, text\/html;q=0\.9,.*text\/plain;q=0\.8/u),
    },
  ]);
});

test('it says that a site could not be reached', async () => {
  const ctx = await startWebHost();

  ctx.state.closed.add('tides.test');

  const fetching = ctx.fetch({ url: 'https://tides.test/spring' });

  await ctx.advance(4000, 500);

  const result = await fetching;

  expect(result).toMatchObject({
    refusal: { kind: 'failed', reason: expect.stringContaining('no connection opened') },
  });
});

test('it asks again when no connection opened, and reads the page once one does', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');
  ctx.state.closed.add('tides.test');

  const fetching = ctx.fetch({ url: 'https://tides.test/spring' });

  await ctx.advance(500);

  ctx.state.closed.clear();

  await ctx.advance(1000, 500);

  const result = await fetching;

  expect(result).toMatchObject({ value: { text: 'High at 6.' } });
});

test('it fetches the raw file of a GitHub page', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://raw.githubusercontent.com/quay/tides/main/README.md', '# Tides', {
    headers: { 'content-type': 'text/plain' },
  });

  const result = await ctx.fetch({ url: 'https://github.com/quay/tides/blob/main/README.md' });

  expect(result).toMatchObject({
    value: {
      url: 'https://raw.githubusercontent.com/quay/tides/main/README.md',
      text: '# Tides',
    },
  });
});

test('it fetches a GitHub page as given when its raw file is not found', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://github.com/quay/tides/blob/main/README.md', 'Sign in to see this.');

  const result = await ctx.fetch({ url: 'https://github.com/quay/tides/blob/main/README.md' });

  expect(result).toMatchObject({
    value: {
      url: 'https://github.com/quay/tides/blob/main/README.md',
      text: 'Sign in to see this.',
    },
  });
});

test('it returns a picture as a file, and no page', async () => {
  const ctx = await startWebHost();
  const picture = await encodeTestPicture({ width: 30, height: 20 }, 'png');

  ctx.writeSite(
    'https://tides.test/chart.png',
    () => new Response(new Uint8Array(picture), { headers: { 'content-type': 'image/png' } }),
  );

  const result = await ctx.fetch({ url: 'https://tides.test/chart.png' });

  expect([result, ctx.opened]).toMatchObject([
    {
      value: {
        pageID: null,
        parts: 0,
        text: null,
        picture: { fileID: expect.any(String), width: 30, height: 20 },
      },
    },
    [],
  ]);
});

test('it erases a fetched picture when the user forgets the fetch action', async () => {
  const ctx = await startWebHost();
  const picture = await encodeTestPicture({ width: 12, height: 14 }, 'png');

  const url = 'https://orchard.test/pear.png';

  ctx.writeSite(
    url,
    () => new Response(new Uint8Array(picture), { headers: { 'content-type': 'image/png' } }),
  );

  const fetched = await ctx.fetch({ url });

  if (fetched.kind !== 'done') {
    throw new Error(fetched.kind);
  }

  const readFiles = async () => {
    const files = await ctx.readKindPayloads('files.saved');

    return files.map((file) => file.kind);
  };

  const before = await readFiles();

  const forgotten = await ctx.act('kernel.forget', {
    subject: { type: 'kernel.action', id: fetched.actionID },
  });

  expect({ before, result: forgotten.kind, after: await readFiles() }).toStrictEqual({
    before: ['present'],
    result: 'done',
    after: ['erased'],
  });
});

test('it discards a picture that arrives after its fetch action is forgotten', async () => {
  const ctx = await startWebHost();
  const picture = await encodeTestPicture({ width: 12, height: 14 }, 'png');

  const url = 'https://orchard.test/pear.png';
  const gate = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();

  ctx.writeSite(url, () => {
    started.resolve();

    return gate.promise;
  });

  const fetching = ctx.fetch({ url });

  await started.promise;

  const forgotten = await ctx.act('kernel.forget', {
    subject: { type: 'kernel.action', id: await ctx.readFetchID() },
  });

  gate.resolve(new Response(new Uint8Array(picture), { headers: { 'content-type': 'image/png' } }));

  await fetching;

  await ctx.advance(1);

  expect({
    result: forgotten.kind,
    saved: await ctx.readKindPayloads('files.saved'),
  }).toStrictEqual({
    result: 'done',
    saved: [],
  });
});

test('it saves a PDF from the web with its original bytes', async () => {
  const ctx = await startWebHost();

  const bytes = new Uint8Array([37, 80, 68, 70, 0, 255]);

  ctx.writeSite(
    'https://tides.test/tables.pdf',
    () => new Response(bytes, { headers: { 'content-type': 'application/pdf' } }),
  );

  const result = await ctx.fetch({ url: 'https://tides.test/tables.pdf' });

  invariant(result.kind === 'done');

  const saved = z.object({ file: z.string() }).parse(result.value);

  const opened = await ctx.readOpenedFile(saved.file);

  expect({ value: result.value, opened, sandboxes: ctx.opened }).toStrictEqual({
    value: {
      url: 'https://tides.test/tables.pdf',
      status: 200,
      contentType: 'application/pdf',
      pageID: null,
      part: null,
      parts: 0,
      text: null,
      isTruncated: false,
      isCached: false,
      blocked: null,
      file: saved.file,
    },
    opened: {
      kind: 'read',
      file: expect.objectContaining({ name: 'tables.pdf', mediaType: 'application/pdf' }),
      bytes,
    },
    sandboxes: [],
  });
});

test('it cuts a page at the limit, and says so', async () => {
  const ctx = await startWebHost({ settings: { pageBytes: 10 } });

  ctx.writePage('https://tides.test/long', 'High water at six.');

  const result = await ctx.fetch({ url: 'https://tides.test/long' });

  expect(result).toMatchObject({ value: { text: 'High water', isTruncated: true } });
});

test('it returns no file when the site sends no body', async () => {
  const ctx = await startWebHost();

  const url = 'https://tides.test/empty';

  ctx.writeSite(url, () => new Response(null, { status: 204 }));

  const result = await ctx.fetch({ url });

  invariant(result.kind === 'done');

  expect(result.value).toStrictEqual({
    url,
    status: 204,
    contentType: null,
    pageID: null,
    part: null,
    parts: 0,
    text: null,
    isTruncated: false,
    isCached: false,
    blocked: null,
  });
});

test('it returns no file when a download passes 25 MiB', async () => {
  const ctx = await startWebHost();

  const url = 'https://tides.test/too-big.zip';

  const chunk = new Uint8Array(1024 * 1024);

  ctx.writeSite(url, () => {
    let chunks = 0;

    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        if (chunks === 26) {
          controller.close();

          return;
        }

        chunks += 1;

        controller.enqueue(chunk);
      },
    });

    return new Response(body, { headers: { 'content-type': 'application/zip' } });
  });

  const result = await ctx.fetch({ url });

  invariant(result.kind === 'done');

  expect(result.value).toStrictEqual({
    url,
    status: 200,
    contentType: 'application/zip',
    pageID: null,
    part: null,
    parts: 0,
    text: null,
    isTruncated: true,
    isCached: false,
    blocked: null,
  });
});

test('it tries a site that fails up to 3 times', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'down', { status: 500 });

  const fetching = ctx.fetch({ url: 'https://tides.test/spring' });

  await ctx.advance(10_000, 500);

  const result = await fetching;

  expect([result, ctx.requests.length]).toMatchObject([
    { refusal: { kind: 'failed', reason: 'https://tides.test/spring answered 500' } },
    3,
  ]);
});

test('it leaves a site alone for as long as the site asks, and says until when', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'Slow down.', {
    status: 429,
    headers: { 'content-type': 'text/plain', 'retry-after': '60' },
  });

  const first = await ctx.fetch({ url: 'https://tides.test/spring' });
  const second = await ctx.fetch({ url: 'https://tides.test/neap' });

  expect([first, second, ctx.requests.length]).toMatchObject([
    { value: { status: 429, text: 'Slow down.' } },
    { refusal: { kind: 'paused', host: 'tides.test', untilMs: 60_000 } },
    1,
  ]);
});

test('it honours a site’s retry delay after you forget a different site’s page', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'Slow down.', {
    status: 429,
    headers: { 'content-type': 'text/plain', 'retry-after': '60' },
  });

  ctx.writePage('https://quay.test/map', 'A harbour map.');

  await ctx.fetch({ url: 'https://quay.test/map' });

  const pageID = await ctx.readNewestPageID();

  await ctx.fetch({ url: 'https://tides.test/spring' });
  await ctx.act('kernel.forget', { subject: { type: 'web.page', id: pageID } });

  const result = await ctx.fetch({ url: 'https://tides.test/neap' });

  expect(result).toMatchObject({
    refusal: { kind: 'paused', host: 'tides.test', untilMs: 60_000 },
  });

  expect(ctx.requests).toHaveLength(2);
});

test('it asks for a second page only once it has the first', async () => {
  const ctx = await startWebHost();

  const gate = Promise.withResolvers<Response>();

  ctx.writeSite('https://tides.test/spring', () => gate.promise);
  ctx.writePage('https://quay.test/', 'The quay.');

  const first = ctx.fetch({ url: 'https://tides.test/spring' });

  await waitFor(() => {
    expect(ctx.requests).toStrictEqual(['https://tides.test/spring']);
  });

  const second = ctx.fetch({ url: 'https://quay.test/' });

  await waitForQuiet();

  const asked = [...ctx.requests];

  gate.resolve(new Response('High at 6.', { headers: { 'content-type': 'text/plain' } }));

  await Promise.all([first, second]);

  expect([asked, ctx.requests]).toStrictEqual([
    ['https://tides.test/spring'],
    ['https://tides.test/spring', 'https://quay.test/'],
  ]);
});

test('it waits out a short pause', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'Slow down.', {
    status: 429,
    headers: { 'content-type': 'text/plain', 'retry-after': '4' },
  });

  ctx.writePage('https://tides.test/neap', 'Low at noon.');

  const first = ctx.fetch({ url: 'https://tides.test/spring' });

  await ctx.advance(14_000, 500);

  await first;

  const fetching = ctx.fetch({ url: 'https://tides.test/neap' });

  await ctx.advance(5000, 500);

  const result = await fetching;

  expect(result).toMatchObject({ value: { text: 'Low at noon.' } });
});

test('it gives up on a pause that grew while it waited', async () => {
  const ctx = await startWebHost();

  const slow = Promise.withResolvers<Response>();

  ctx.writeSite('https://tides.test/slow', () => slow.promise);
  ctx.writePage('https://tides.test/neap', 'Low at noon.');

  ctx.writePage('https://tides.test/spring', 'Slow down.', {
    status: 503,
    headers: { 'content-type': 'text/plain', 'retry-after': '2' },
  });

  const slowFetch = ctx.fetch({ url: 'https://tides.test/slow' });
  const pausing = ctx.fetch({ url: 'https://tides.test/spring' });

  await ctx.advance(1);

  const fetching = ctx.fetch({ url: 'https://tides.test/neap' });

  await ctx.advance(1);

  slow.resolve(new Response('Slow down.', { status: 429, headers: { 'retry-after': '120' } }));

  await ctx.advance(20_000, 500);
  await Promise.all([slowFetch, pausing]);

  const result = await fetching;

  expect([result, ctx.requests.includes('https://tides.test/neap')]).toMatchObject([
    { refusal: { kind: 'paused', host: 'tides.test' } },
    false,
  ]);
});

test('it names the bot protection that answered, and sets no pause for it', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'Just a moment...', {
    status: 403,
    headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge', 'retry-after': '60' },
  });

  ctx.writePage('https://tides.test/neap', 'Low at noon.');

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });
  const next = await ctx.fetch({ url: 'https://tides.test/neap' });

  expect([result, next, ctx.requests.length]).toMatchObject([
    {
      value: {
        status: 403,
        blocked: "blocked by the site's bot protection (Cloudflare challenge)",
        text: 'Just a moment...',
      },
    },
    { value: { text: 'Low at noon.' } },
    2,
  ]);
});

test('it pauses the site that redirected and the one where the redirect ended', async () => {
  const ctx = await startWebHost();

  ctx.writeRedirect('https://tides.test/spring', 'https://quay.test/spring');

  ctx.writePage('https://quay.test/spring', 'Slow down.', {
    status: 429,
    headers: { 'content-type': 'text/plain', 'retry-after': '60' },
  });

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const first = await ctx.fetch({ url: 'https://tides.test/neap' });
  const second = await ctx.fetch({ url: 'https://quay.test/neap' });

  expect([first, second]).toMatchObject([
    { refusal: { kind: 'paused', host: 'tides.test' } },
    { refusal: { kind: 'paused', host: 'quay.test' } },
  ]);
});

test('it answers from the stored copy while the site is paused', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.', {
    headers: { 'content-type': 'text/html', 'retry-after': '60' },
  });

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const result = await ctx.fetch({ url: 'https://tides.test/spring#noon' });

  expect(result).toMatchObject({ value: { isCached: true, text: 'High at 6.' } });
});

test('it fetches a GitHub page as given when its raw file is rate limited', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://raw.githubusercontent.com/quay/tides/main/README.md', 'Slow down.', {
    status: 403,
    headers: { 'content-type': 'text/plain', 'retry-after': '60' },
  });

  ctx.writePage('https://github.com/quay/tides/blob/main/README.md', 'Tides');

  const result = await ctx.fetch({ url: 'https://github.com/quay/tides/blob/main/README.md' });

  expect(result).toMatchObject({ value: { text: 'Tides' } });
});

test('it asks the rules about the raw form of a page before it goes there', async () => {
  const ctx = await startWebHost();

  ctx.state.denied.set('raw.githubusercontent.com', 'deny');

  const result = await ctx.fetch({ url: 'https://github.com/quay/tides/blob/main/README.md' });

  expect([result, ctx.requests]).toMatchObject([{ kind: 'denied' }, []]);
});

test('it gives no stored copy that ended at a site which a rule denies since', async () => {
  const ctx = await startWebHost();

  ctx.writeRedirect('https://tides.test/spring', 'https://quay.test/spring');
  ctx.writePage('https://quay.test/spring', 'High at 6.');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  ctx.state.denied.set('quay.test', 'deny');

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect(result).toMatchObject({ kind: 'denied' });
});

test('it opens no page of another conversation', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', '[neap](https://tides.test/neap)');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const pageID = await ctx.readNewestPageID();

  ctx.state.transcriptID = 'another';

  const page = await ctx.fetch({ pageID, part: 1 });
  const link = await ctx.fetch({ linkID: 'L1' });

  expect([page, link, ctx.requests.length]).toMatchObject([
    {
      refusal: {
        kind: 'unknown-id',
        reason:
          'that is no page of this session. A page ID works only in the session that fetched the page, so fetch the page again by its URL',
      },
    },
    {
      refusal: {
        kind: 'unknown-id',
        reason:
          'L1 is no link of this session. A link ID works only in the session that showed the link, so fetch the page that showed it again by its URL',
      },
    },
    1,
  ]);
});

test('it cuts a kept secret from the text and the links, also where two parts meet', async () => {
  const ctx = await startWebHost({ settings: { partBytes: 30 } });

  ctx.writePage(
    'https://tides.test/spring',
    'The code of the harbour is hush. [open](https://quay.test/hush)',
  );

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const log = await ctx.readOpenedLog();

  expect(JSON.stringify(log)).not.toInclude('hush');
});

test('it forgets a page, whose ID then opens nothing', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const pageID = await ctx.readNewestPageID();

  await ctx.act('kernel.forget', { subject: { type: 'web.page', id: pageID } });

  const result = await ctx.fetch({ pageID, part: 1 });

  expect(result).toMatchObject({
    refusal: {
      kind: 'unknown-id',
      reason:
        'nixie can open no page with that ID, because it was forgotten or damaged, or the ID is wrong, so fetch the page again by its URL',
    },
  });
});

test.each([
  ['both a URL and a link', { url: 'https://tides.test/', linkID: 'L1' }],
  ['none of the three', {}],
  ['a page ID alone', { pageID: 'page-1' }],
  ['a page ID to fetch afresh', { pageID: 'page-1', part: 1, fresh: true }],
  ['a part and a text to find', { url: 'https://tides.test/', part: 1, find: 'neap' }],
  ['a part of 0', { url: 'https://tides.test/', part: 0 }],
])('it takes no call with %s', async (_, input) => {
  const ctx = await startWebHost();
  const result = await ctx.fetch(input);

  expect([result, ctx.requests]).toMatchObject([{ kind: 'invalid' }, []]);
});

test('it gives up on a site that says nothing for 15 seconds', async () => {
  const ctx = await startWebHost();

  ctx.writeSite(
    'https://tides.test/spring',
    (request) =>
      new Promise((_resolve, reject) => {
        request.signal?.addEventListener('abort', () => {
          reject(new Error('given up'));
        });
      }),
  );

  const fetching = ctx.fetch({ url: 'https://tides.test/spring' });

  // The first step lets the request go out.
  await ctx.advance(16_000, 1000);

  const result = await fetching;

  expect(result).toMatchObject({
    refusal: { kind: 'failed', reason: 'tides.test did not answer within 15 seconds' },
  });
});

test('it keeps an existing browser link tag in the transcript that showed it', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', '[neap](https://tides.test/neap)');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const link = await ctx.read(ctx.web.feature, (tx) =>
    ctx.web.readLinkAddress(tx.wired, { cause: [] }, '[L1 · tides.test/neap]'),
  );

  ctx.state.transcriptID = 'second';

  const elsewhere = await ctx.read(ctx.web.feature, (tx) =>
    ctx.web.readLinkAddress(tx.wired, { cause: [] }, 'L1'),
  );

  expect({ link, elsewhere }).toStrictEqual({
    link: 'https://tides.test/neap',
    elsewhere: null,
  });
});

test('it opens no page or link of a transcript that ended', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', '[neap](https://tides.test/neap)');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const pageID = await ctx.readNewestPageID();

  await ctx.startAfresh('second');

  const page = await ctx.fetch({ pageID, part: 1 });
  const link = await ctx.fetch({ linkID: 'L1' });

  expect([page, link]).toMatchObject([
    {
      refusal: {
        kind: 'unknown-id',
        reason:
          'that is no page of this session. A page ID works only in the session that fetched the page, so fetch the page again by its URL',
      },
    },
    {
      refusal: {
        kind: 'unknown-id',
        reason:
          'L1 is no link of this session. A link ID works only in the session that showed the link, so fetch the page that showed it again by its URL',
      },
    },
  ]);
});

test('it stores nothing when the conversation started afresh while the page was out', async () => {
  const ctx = await startWebHost();

  const gate = Promise.withResolvers<Response>();

  ctx.writeSite('https://tides.test/spring', () => gate.promise);

  const fetching = ctx.fetch({ url: 'https://tides.test/spring' });

  await ctx.advance(1);
  await ctx.startAfresh('second');

  gate.resolve(new Response('High at 6.', { headers: { 'content-type': 'text/html' } }));

  const result = await fetching;
  const pageID = await ctx.readNewestPageID();

  expect([result, pageID]).toMatchObject([
    {
      refusal: {
        kind: 'failed',
        reason: 'the session ended while the page was fetched, so fetch the page again by its URL',
      },
    },
    null,
  ]);
});

test('it keeps no picture when the conversation started afresh while the picture was out', async () => {
  const ctx = await startWebHost();
  const picture = await encodeTestPicture({ width: 30, height: 20 }, 'png');

  const gate = Promise.withResolvers<Response>();

  ctx.writeSite('https://tides.test/chart.png', () => gate.promise);

  const fetching = ctx.fetch({ url: 'https://tides.test/chart.png' });

  await ctx.advance(1);
  await ctx.startAfresh('second');

  gate.resolve(new Response(new Uint8Array(picture), { headers: { 'content-type': 'image/png' } }));

  const result = await fetching;

  expect(result).toMatchObject({
    refusal: {
      kind: 'failed',
      reason: 'the session ended while the page was fetched, so fetch the page again by its URL',
    },
  });
});

test('it removes the oldest page once the transcript holds too much, and keeps its links', async () => {
  const ctx = await startWebHost({ settings: { transcriptBytes: 20 } });

  ctx.writePage('https://tides.test/a', '[neap](https://tides.test/neap)');
  ctx.writePage('https://tides.test/b', 'Low water comes at noon.');
  ctx.writePage('https://tides.test/neap', 'Neap');

  await ctx.fetch({ url: 'https://tides.test/a' });

  const pageID = await ctx.readNewestPageID();

  await ctx.fetch({ url: 'https://tides.test/b' });

  const page = await ctx.fetch({ pageID, part: 1 });
  const link = await ctx.fetch({ linkID: 'L1' });

  expect([page, link]).toMatchObject([
    { refusal: { kind: 'unknown-id', reason: expect.stringContaining('make room') } },
    { value: { text: 'Neap' } },
  ]);
});

test('it says that the sandbox failed, and that a page was not read', async () => {
  const ctx = await startWebHost({
    reader: {
      image: 'reader:1',
      limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
      readText: () => Promise.reject(new Error('the program ended')),
    },
  });

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect(result).toMatchObject({
    refusal: {
      kind: 'failed',
      reason: 'nixie could not read what https://tides.test/spring sent in its sandbox',
    },
  });
});

test('it fetches nothing where nixie has no sandbox', async () => {
  const ctx = await startWebHost({ reader: null });
  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect([result, ctx.requests]).toMatchObject([
    { refusal: { reason: expect.stringContaining('no sandbox here') } },
    [],
  ]);
});

test('it fetches nothing for work of no conversation', async () => {
  const ctx = await startWebHost();

  ctx.state.transcriptID = null;

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect([result, ctx.requests]).toMatchObject([{ refusal: { kind: 'failed' } }, []]);
});

test('it names the bot protection that failed a page, and asks once', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'Just a moment...', {
    status: 503,
    headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' },
  });

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect([result, ctx.requests.length]).toMatchObject([
    {
      refusal: {
        kind: 'failed',
        reason:
          "https://tides.test/spring answered 503, blocked by the site's bot protection (Cloudflare challenge)",
      },
    },
    1,
  ]);
});

test('it never falls back to http once https connected and then failed', async () => {
  const ctx = await startWebHost();

  ctx.writeSite('https://tides.test/spring', () => Promise.reject(new Error('the line dropped')));
  ctx.writePage('http://tides.test/spring', 'High at 6.');

  const fetching = ctx.fetch({ url: 'http://tides.test/spring' });

  await ctx.advance(10_000, 500);

  const result = await fetching;

  expect([result, new Set(ctx.requests)]).toMatchObject([
    { refusal: { kind: 'failed', reason: 'tides.test gave no answer' } },
    new Set(['https://tides.test/spring']),
  ]);
});

test('it covers only the URL that the user typed when the setting says so', async () => {
  const ctx = await startWebHost({ settings: { typedAddressCovers: 'address' } });

  ctx.state.typed.add('https://tides.test/?key=hush');
  ctx.writeRedirect('https://tides.test/?key=hush', 'https://quay.test/?key=hush');

  const result = await ctx.fetch({ url: 'https://tides.test/?key=hush' });

  expect([result, ctx.requests]).toMatchObject([
    { refusal: { kind: 'refused', reason: expect.stringContaining('holds a secret') } },
    ['https://tides.test/?key=hush'],
  ]);
});

test('it refuses a picture it cannot fit within the display limit', async () => {
  const ctx = await startWebHost({ settings: { pictureBytes: 10 } });
  const picture = await encodeTestPicture({ width: 30, height: 20 }, 'png');

  ctx.writeSite(
    'https://tides.test/chart.png',
    () => new Response(new Uint8Array(picture), { headers: { 'content-type': 'image/png' } }),
  );

  const result = await ctx.fetch({ url: 'https://tides.test/chart.png' });

  expect(result).toMatchObject({
    refusal: { kind: 'failed', reason: expect.toInclude("can't show") },
  });
});

test('it refuses a link ID that reads like none', async () => {
  const ctx = await startWebHost();
  const result = await ctx.fetch({ linkID: 'twelve' });

  expect(result).toMatchObject({
    refusal: { kind: 'unknown-id', reason: 'that is no link ID; one reads like L12' },
  });
});

test.each(['L1', '[L1 · quay.test/neap]', 'l1'])(
  'it says that %s is a link ID when it is given as a page ID',
  async (pageID) => {
    const ctx = await startWebHost();
    const result = await ctx.fetch({ pageID, part: 1 });

    expect(result).toMatchObject({
      refusal: {
        kind: 'unknown-id',
        reason: 'L1 is a link ID, not a page ID, so give it as linkID',
      },
    });
  },
);

test('it says that a page ID is one when it is given as a link ID', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const pageID = await ctx.readNewestPageID();
  const stored = await ctx.fetch({ linkID: pageID });
  const short = await ctx.fetch({ linkID: ' pag_7k2m ' });

  expect([stored, short]).toMatchObject([
    {
      refusal: {
        kind: 'unknown-id',
        reason: `${String(pageID)} is a page ID, not a link ID, so give it as pageID with part or find`,
      },
    },
    { refusal: { reason: expect.stringContaining('pag_7k2m is a page ID') } },
  ]);
});

test('it reads a page whose address the user typed with a user name and a password, and keeps neither', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');
  ctx.state.typed.add('https://gate:marrow@tides.test/spring');

  const result = await ctx.fetch({ url: 'https://gate:marrow@tides.test/spring' });
  const sentences = await ctx.listSentences('web.fetch');
  const log = await ctx.readOpenedLog();

  const holding = log
    .filter((event) => JSON.stringify(event).includes('marrow'))
    .map((event) => event.envelope.kind);

  expect({ result, requests: ctx.requests, sentences, holding }).toMatchObject({
    result: { value: { url: 'https://tides.test/spring', text: 'High at 6.' } },
    requests: ['https://tides.test/spring'],
    sentences: ['Read https://tides.test/spring'],

    // The kernel's own record of what the caller sent.
    holding: ['kernel.action-started'],
  });
});

test('it goes to a typed URL with a login and a secret, and where that redirects, and keeps no login', async () => {
  const ctx = await startWebHost();

  ctx.state.typed.add('https://gate:marrow@tides.test/?key=hush');
  ctx.writeRedirect('https://tides.test/?key=hush', 'https://tides.test/in?key=hush');
  ctx.writePage('https://tides.test/in?key=hush', 'High at 6.');

  const result = await ctx.fetch({ url: 'https://gate:marrow@tides.test/?key=hush' });
  const log = await ctx.readOpenedLog();

  const holding = log
    .filter((event) => JSON.stringify(event).includes('marrow'))
    .map((event) => event.envelope.kind);

  expect([result, holding]).toMatchObject([
    { value: { text: 'High at 6.' } },

    // The kernel's own record of what the caller sent.
    ['kernel.action-started'],
  ]);
});

test('it never follows a redirect to an address with a secret for a login that nobody typed', async () => {
  const ctx = await startWebHost();

  ctx.state.typed.add('https://tides.test/spring');
  ctx.writeRedirect('https://tides.test/spring', 'https://quay.test/?key=hush');

  const result = await ctx.fetch({ url: 'https://gate@tides.test/spring' });

  expect([result, ctx.requests]).toMatchObject([
    { refusal: { reason: expect.stringContaining('holds a secret') } },
    ['https://tides.test/spring'],
  ]);
});

test('it shows no user name of a link that the log holds with one', async () => {
  const ctx = await startWebHost();

  await ctx.write(ctx.web.feature, async (tx) => {
    const url = 'https://marrow@tides.test/spring';

    await tx.append({
      kind: 'web.linked',
      subject: tx.newSubject('web.links'),
      clear: { transcriptID: 'first', firstNumber: 1, urlKeys: [tx.fingerprint(url)] },

      payload: { urls: [url] },
    });
  });

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  const result = await ctx.fetch({ linkID: 'L1' });
  const sentences = await ctx.listSentences('web.fetch');

  expect([result, sentences]).toMatchObject([
    { value: { text: 'High at 6.' } },
    ['Read https://tides.test/spring'],
  ]);
});

test('it follows a redirect to an address with a user name, and never sends or keeps it', async () => {
  const ctx = await startWebHost();

  ctx.writeRedirect('https://tides.test/spring', 'https://marrow@quay.test/in');
  ctx.writePage('https://quay.test/in', 'High at 6.');

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });
  const log = await ctx.readOpenedLog();

  expect([result, ctx.requests, JSON.stringify(log).includes('marrow')]).toMatchObject([
    { value: { url: 'https://quay.test/in', text: 'High at 6.' } },
    ['https://tides.test/spring', 'https://quay.test/in'],
    false,
  ]);
});

test('it opens a link with a user name, and never sends or shows it', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', '[neap](https://marrow@quay.test/neap)');
  ctx.writePage('https://quay.test/neap', 'Low at noon.');

  const page = await ctx.fetch({ url: 'https://tides.test/spring' });
  const opened = await ctx.fetch({ linkID: 'L1' });
  const sentences = await ctx.listSentences('web.fetch');

  expect({ page, opened, sentences, requests: ctx.requests }).toMatchObject({
    page: { value: { text: 'neap [L1 · quay.test/neap]' } },
    opened: { value: { url: 'https://quay.test/neap', text: 'Low at noon.' } },
    sentences: ['Read https://tides.test/spring', 'Read https://quay.test/neap'],
    requests: ['https://tides.test/spring', 'https://quay.test/neap'],
  });
});

test('it follows a link with an unkept password and leaves its login out of the request', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', '[neap](https://gate:marrow@quay.test/neap)');
  ctx.writePage('https://quay.test/neap', 'Low at noon.');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const opened = await ctx.fetch({ linkID: 'L1' });

  expect([opened, ctx.requests]).toMatchObject([
    { value: { url: 'https://quay.test/neap', text: 'Low at noon.' } },
    ['https://tides.test/spring', 'https://quay.test/neap'],
  ]);
});

test.each([
  ['with an open site as its user name', 'https://tides.test@shut.test/in'],
  ['with a dot at its end', 'https://shut.test./in'],
  ['with both', 'https://tides.test@SHUT.test./in'],
])('it never goes to a denied site written %s, asked for or redirected to', async (_, url) => {
  const ctx = await startWebHost();

  ctx.state.denied.set('shut.test', 'deny');
  ctx.writeRedirect('https://tides.test/spring', url);

  const asked = await ctx.fetch({ url });
  const redirected = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect([asked, redirected, ctx.requests]).toMatchObject([
    { kind: 'denied' },
    {
      refusal: {
        host: 'shut.test',
        reason: 'tides.test redirected to shut.test, where nixie may not go: a rule of the test',
      },
    },
    ['https://tides.test/spring'],
  ]);
});

test('it reads a site whose host ends in a dot, and answers for both forms from one copy', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  const dotted = await ctx.fetch({ url: 'https://tides.test./spring' });
  const plain = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect([dotted, plain, ctx.requests]).toMatchObject([
    { value: { url: 'https://tides.test/spring', isCached: false } },
    { value: { isCached: true } },
    ['https://tides.test/spring'],
  ]);
});

test('it takes 15 seconds at most for a page and its raw form together', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://raw.githubusercontent.com/quay/tides/main/spring.md', 'Slow down.', {
    status: 429,
    headers: { 'content-type': 'text/plain', 'retry-after': '4' },
  });

  ctx.writeSite(
    'https://github.com/quay/tides/blob/main/spring.md',
    (request) =>
      new Promise((_resolve, reject) => {
        request.signal?.addEventListener('abort', () => {
          reject(new Error('stopped'));
        });
      }),
  );

  const fetching = ctx.fetch({ url: 'https://github.com/quay/tides/blob/main/spring.md' });

  await ctx.advance(16_000, 500);

  const result = await fetching;

  expect(result).toMatchObject({
    refusal: {
      kind: 'failed',
      reason: expect.stringContaining('did not answer within 15 seconds'),
    },
  });
});

test('it tells the assistant that link and page IDs last for the session', async () => {
  const ctx = await startWebHost();

  expect(ctx.web.feature.operations['web.fetch'].description).toInclude(
    'Link and page IDs last for this session only.',
  );
});
