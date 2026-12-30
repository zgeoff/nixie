import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { pickPage } from '../test-utils/pick-page.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();
  const tab = await host.openTab('ses-desk');

  // Shows a widget whose page declares the sources, and gives what a page of it can ask.
  const showSources = async (
    ...sources: readonly { url: string; within?: string; refreshMinutes?: number }[]
  ) => {
    const added = await host.addWidget({ manifest: { sources } });

    await host.fillScreen(tab.screenID, added.instanceID);

    const scene = await tab.waitForScene(
      (one) => one.layout?.regions.some((region) => region.page !== null) === true,
    );

    const shownID = pickPage(scene).shownID;
    const count = { asked: 0 };

    // What nixie.data gives for the address, with the parts of its body put together.
    const readData = async (url: string) => {
      count.asked += 1;

      const readID = `read-${String(count.asked)}`;

      tab.report({ kind: 'read-data', readID, shownID, url });

      const listParts = () =>
        tab.received.flatMap((message) =>
          message.kind === 'data' && message.readID === readID ? [message] : [],
        );

      await waitFor(() => {
        expect(listParts().at(-1)?.end).toBeObject();
      });

      const parts = listParts();

      return { body: parts.map((message) => message.part).join(''), end: parts.at(-1)?.end };
    };

    return { ...added, shownID, readData };
  };

  return { ...host, tab, showSources, runFetches: () => host.runWorker('screens.page-data') };
}

test('it fetches a declared address once the page shows, and tells the page', async () => {
  const ctx = await setupTest();

  const url = 'https://tides.example/a';

  const shown = await ctx.showSources({ url });
  const before = await shown.readData(url);

  ctx.outside.answers.set('https://tides.example', () =>
    Response.json({ height: 2 }, { status: 200 }),
  );

  await ctx.runFetches();

  const after = await shown.readData(url);

  expect({
    before: before.end,
    after,
    told: ctx.tab.received.filter((message) => message.kind === 'source-changed'),
  }).toStrictEqual({
    before: { kind: 'refused', code: 'NOT_READY' },
    after: {
      body: '{"height":2}',
      end: {
        kind: 'whole',
        status: 200,
        type: expect.stringContaining('application/json'),
        fetchedAt: '2030-01-01T00:00:00.000Z',
      },
    },
    told: [{ kind: 'source-changed', shownID: shown.shownID, url }],
  });
});

test('it gives a page only the addresses that it declared', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showSources({ url: 'https://tides.example/a' });

  await ctx.runFetches();

  const other = await shown.readData('https://tides.example/b');

  expect(other.end).toStrictEqual({ kind: 'refused', code: 'NOT_DECLARED' });
});

test('it fetches again after the minutes that the page asked for, and once without any', async () => {
  const ctx = await setupTest();

  await ctx.showSources(
    { url: 'https://tides.example/often', refreshMinutes: 5 },
    { url: 'https://moon.example/once' },
  );

  const next = await ctx.runFetches();

  ctx.advance(5 * 60_000 - 1);

  await ctx.runFetches();

  ctx.advance(1);

  await ctx.runFetches();

  expect({
    waits: next === null ? null : next - Date.UTC(2030, 0, 1),
    requests: ctx.outside.requests.toSorted(),
  }).toStrictEqual({
    waits: 5 * 60_000,
    requests: [
      'https://moon.example/once',
      'https://tides.example/often',
      'https://tides.example/often',
    ],
  });
});

test('it fetches nothing for a screen that is off, or that no tab shows', async () => {
  const ctx = await setupTest();

  await ctx.showSources({ url: 'https://tides.example/a', refreshMinutes: 5 });
  await ctx.desk.run('screens.switch', { isOn: false });
  await ctx.runFetches();
  await ctx.desk.run('screens.switch', { isOn: true });

  ctx.tab.close();
  ctx.advance(61_000);

  await ctx.runFetches();

  expect(ctx.outside.requests).toStrictEqual([]);
});

test('it follows a redirect on the same site, and none to another or to a secret', async () => {
  const ctx = await setupTest();

  const seen = { count: 0 };

  ctx.outside.answers.set('https://tides.example', () => {
    seen.count += 1;

    return seen.count === 1
      ? new Response(null, { status: 302, headers: { location: '/moved' } })
      : new Response('high');
  });

  ctx.outside.answers.set('https://moon.example', () =>
    Response.redirect('https://weeds.example/'),
  );

  ctx.outside.answers.set('https://sun.example', () =>
    Response.redirect('https://sun.example/s%6b-secret'),
  );

  const shown = await ctx.showSources(
    { url: 'https://tides.example/a' },
    { url: 'https://moon.example/a' },
    { url: 'https://sun.example/a' },
  );

  await ctx.runFetches();

  expect({
    requests: ctx.outside.requests.toSorted(),
    tides: await shown.readData('https://tides.example/a'),
    moon: await shown.readData('https://moon.example/a'),
    sun: await shown.readData('https://sun.example/a'),
  }).toMatchObject({
    requests: [
      'https://moon.example/a',
      'https://sun.example/a',
      'https://tides.example/a',
      'https://tides.example/moved',
    ],
    tides: { body: 'high', end: { kind: 'whole' } },
    moon: { end: { kind: 'refused', code: 'REFUSED' } },
    sun: { end: { kind: 'refused', code: 'REFUSED' } },
  });
});

test('it leaves a site alone for as long as the site asks', async () => {
  const ctx = await setupTest();

  ctx.outside.answers.set(
    'https://tides.example',
    () => new Response('busy', { status: 429, headers: { 'retry-after': '600' } }),
  );

  await ctx.showSources(
    { url: 'https://tides.example/a', refreshMinutes: 5 },
    { url: 'https://tides.example/b', refreshMinutes: 5 },
  );

  const next = await ctx.runFetches();

  expect([ctx.outside.requests, next]).toStrictEqual([
    ['https://tides.example/a'],
    Date.UTC(2030, 0, 1) + 600_000,
  ]);
});

test.each([
  ['the site could not be reached', 'unresolved' as const, 5],
  ['the site was busy', () => new Response('busy', { status: 503 }), 5],
  [
    'the site named a time',
    () => new Response('busy', { status: 503, headers: { 'retry-after': '60' } }),
    1,
  ],
  ['the server behind the site was down', () => new Response('down', { status: 502 }), 5],
])('it asks again for a source that it reads once when %s', async (_why, answer, minutes) => {
  const ctx = await setupTest();

  const url = 'https://moon.example/once';

  ctx.outside.answers.set('https://moon.example', answer);

  const shown = await ctx.showSources({ url });
  const next = await ctx.runFetches();

  ctx.outside.answers.set('https://moon.example', () => new Response('full'));
  ctx.advance(minutes * 60_000);

  const last = await ctx.runFetches();
  const read = await shown.readData(url);

  expect({ next, last, read }).toStrictEqual({
    next: Date.UTC(2030, 0, 1) + minutes * 60_000,
    last: null,
    read: {
      body: 'full',
      end: {
        kind: 'whole',
        status: 200,
        type: expect.any(String),
        fetchedAt: expect.any(String),
      },
    },
  });
});

test('it asks a source that waits its turn before it asks again for one that keeps failing on the same site', async () => {
  const ctx = await setupTest();

  ctx.outside.answers.set('https://tides.example', () =>
    ctx.outside.requests.at(-1) === 'https://tides.example/broken'
      ? new Response('busy', { status: 503 })
      : new Response('high'),
  );

  await ctx.showSources(
    { url: 'https://tides.example/broken' },
    { url: 'https://tides.example/a', refreshMinutes: 5 },
  );

  await ctx.runFetches();

  ctx.advance(5 * 60_000);

  await ctx.runFetches();

  expect(ctx.outside.requests).toStrictEqual([
    'https://tides.example/broken',
    'https://tides.example/a',
    'https://tides.example/broken',
  ]);
});

test('it takes your own placing of a page as your answer, and asks nobody for a rule', async () => {
  const ctx = await setupTest();

  ctx.rules.ruling = 'ask';

  const url = 'http://sensor.example/status';

  const shown = await ctx.showSources({ url, within: '192.168.4.0/24' });

  await ctx.runFetches();

  const refused = await shown.readData(url);

  await ctx.desk.run('screens.place', {
    screenID: ctx.tab.screenID,
    region: 'main',
    instanceID: shown.instanceID,
  });

  await ctx.runFetches();

  expect([refused.end, ctx.outside.requests]).toStrictEqual([
    { kind: 'refused', code: 'REFUSED' },
    [url],
  ]);
});

test('it leaves the failure of a source out of the errors of a revision published since', async () => {
  const ctx = await setupTest();

  ctx.outside.answers.set('https://tides.example', 'unresolved');

  const shown = await ctx.showSources({ url: 'https://tides.example/a' });

  await ctx.runFetches();

  const widgetID = shown.widgetID;
  const put = { path: 'index.html', text: '<p>Ebb</p>' };

  await ctx.conversation.run('screens.edit-widget', { widgetID, revision: 1, changes: [{ put }] });
  await ctx.conversation.run('screens.publish-widget', { widgetID, revision: 2 });

  const read = await ctx.conversation.run('screens.read-widget', { instanceID: shown.instanceID });

  expect(read).toMatchObject({ errors: [] });
});

test('it tries a source that failed again after its own minutes, and names its site and the failure', async () => {
  const ctx = await setupTest();

  ctx.outside.answers.set('https://tides.example', 'unresolved');

  const shown = await ctx.showSources({ url: 'https://tides.example/a', refreshMinutes: 5 });

  await ctx.runFetches();

  const failed = await shown.readData('https://tides.example/a');
  const read = await ctx.conversation.run('screens.read-widget', { instanceID: shown.instanceID });

  ctx.outside.answers.set('https://tides.example', () => new Response('high'));
  ctx.advance(5 * 60_000);

  await ctx.runFetches();

  const later = await shown.readData('https://tides.example/a');

  expect([failed.end, read, later.body]).toMatchObject([
    { kind: 'refused', code: 'FAILED' },
    { errors: [{ message: expect.stringMatching(/^https:\/\/tides\.example: the site gave/u) }] },
    'high',
  ]);
});

test('it drops what it fetched once the page is gone from the screen', async () => {
  const ctx = await setupTest();

  const url = 'https://tides.example/a';

  const shown = await ctx.showSources({ url });

  await ctx.runFetches();
  await ctx.conversation.run('screens.set-layout', { screenID: ctx.tab.screenID, clear: true });
  await ctx.tab.waitForScene((scene) => scene.layout === null);

  const gone = await shown.readData(url);

  expect(gone.end).toStrictEqual({ kind: 'refused', code: 'NOT_DECLARED' });
});

test('it fetches the pages of one site that two actions placed, in rounds of their own', async () => {
  const ctx = await setupTest();

  await ctx.showSources({ url: 'https://tides.example/a' });

  const hall = await ctx.openTab('ses-hall');

  await ctx.hall.run('screens.switch', { isOn: true });

  const other = await ctx.addWidget({
    name: 'Moon',
    manifest: { sources: [{ url: 'https://tides.example/b' }] },
  });

  await ctx.fillScreen(hall.screenID, other.instanceID);
  await hall.waitForScene((scene) => (scene.layout?.regions[0]?.page ?? null) !== null);
  await ctx.runFetches();

  const first = [...ctx.outside.requests];

  await ctx.runFetches();

  expect([first, ctx.outside.requests.toSorted()]).toStrictEqual([
    [expect.stringMatching(/^https:\/\/tides\.example\/[ab]$/u)],
    ['https://tides.example/a', 'https://tides.example/b'],
  ]);
});

test('it sends a large body in parts that add up to it', async () => {
  const ctx = await setupTest();

  const url = 'https://tides.example/a';
  const body = 'tide '.repeat(60_000);

  ctx.outside.answers.set('https://tides.example', () => new Response(body));

  const shown = await ctx.showSources({ url });

  await ctx.runFetches();

  const read = await shown.readData(url);

  expect([read.body === body, read.end]).toMatchObject([true, { kind: 'whole' }]);
});

test('it fetches and refreshes a private HTTP address with its declared range', async () => {
  const ctx = await setupTest();

  const url = 'http://sensor.example/status';
  const within = '192.168.4.0/24';

  ctx.outside.answers.set('http://sensor.example', () => Response.json({ temperature: 21 }));

  const shown = await ctx.showSources({ url, within, refreshMinutes: 5 });

  await ctx.runFetches();

  ctx.advance(5 * 60_000);

  await ctx.runFetches();

  const read = await shown.readData(url);

  expect({
    read,
    requests: ctx.outside.requests,
    contacts: ctx.judged
      .filter((call) => call.operation.endsWith('page-data'))
      .map((call) => call.contacts),
  }).toStrictEqual({
    read: {
      body: '{"temperature":21}',
      end: {
        kind: 'whole',
        status: 200,
        type: expect.stringContaining('application/json'),
        fetchedAt: '2030-01-01T00:05:00.000Z',
      },
    },
    requests: [url, url],
    contacts: [
      [{ origin: 'http://sensor.example', within }],
      [{ origin: 'http://sensor.example', within }],
    ],
  });
});
