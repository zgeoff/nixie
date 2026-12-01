import { expect, test } from 'bun:test';
import { network } from '@heynixie/mock-server';
import { HttpResponse, http } from 'msw';
import { startGmailTools } from '../test-utils/start-gmail-tools';
import { buildDriveSearchTool } from './build-drive-search-tool';

async function setupTest() {
  const ctx = await startGmailTools();

  const tool = ctx.findAction('drive.search').tool;

  const runGoogleSearch = (input: Record<string, string | number>) =>
    buildDriveSearchTool({
      ...ctx.deps,
      hosts: { ...ctx.deps.hosts, apisOrigin: 'https://www.googleapis.com' },
      access: {
        ...ctx.deps.access,
        readLiveContexts: () =>
          Promise.resolve([{ ...ctx.site.context, fetch: (url, init) => fetch(url, init) }]),
      },
    }).run(
      {
        callID: 'call-1',
        tool: 'drive.search',
        input: { connection: 'k3x9m2p7qa', ...input },
        toolUseID: null,
      },
      ctx.buildContext(),
    );

  return {
    ...ctx,
    runGoogleSearch,
    runSearch: (input: Record<string, string | number>) =>
      tool.run(
        {
          callID: 'call-1',
          tool: 'drive.search',
          input: { connection: 'k3x9m2p7qa', ...input },
          toolUseID: null,
        },
        ctx.buildContext(),
      ),
  };
}

test('it returns each file with its ID, a sealed name and endorsed fields', async () => {
  const ctx = await setupTest();

  const seeded = ctx.site.drive.seed({
    name: 'Trip plan',
    mimeType: 'application/vnd.google-apps.document',
    text: 'Flights and hotels',
  });

  const outcome = await ctx.runSearch({ query: 'plan' });

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      files: [
        {
          file: `k3x9m2p7qa.${seeded.id}`,
          name: expect.stringContaining('<tool-result source="untrusted"'),
          type: 'google_doc',
          bytes: null,
          modifiedAt: '2026-11-20T09:01:00.000Z',
        },
      ],
      next: null,
    },
    record: { files: [{ name: 'Trip plan' }] },
  });
});

test('it finds a file by its content as well as its name', async () => {
  const ctx = await setupTest();

  ctx.site.drive.seed({ name: 'Notes', text: 'The hotel is booked' });

  const outcome = await ctx.runSearch({ query: 'hotel' });

  expect(outcome).toMatchObject({ status: 'ok', record: { files: [{ name: 'Notes' }] } });
});

test('it finds a file by the start of a word in its name', async () => {
  const ctx = await setupTest();

  ctx.site.drive.seed({ name: 'Itinerary', text: 'Flights and hotels' });

  const outcome = await ctx.runSearch({ query: 'itin' });

  expect(outcome).toMatchObject({ status: 'ok', record: { files: [{ name: 'Itinerary' }] } });
});

test('it finds a file by the start of its whole name, spaces included', async () => {
  const ctx = await setupTest();

  ctx.site.drive.seed({ name: 'Trip plan', text: 'Flights and hotels' });

  const outcome = await ctx.runSearch({ query: 'Trip pl' });

  expect(outcome).toMatchObject({ status: 'ok', record: { files: [{ name: 'Trip plan' }] } });
});

test('it finds no file whose name holds the query only inside a word', async () => {
  const ctx = await setupTest();

  ctx.site.drive.seed({ name: 'Subplanning', text: 'Flights and hotels' });

  const outcome = await ctx.runSearch({ query: 'plan' });

  expect(outcome).toMatchObject({ status: 'ok', result: { files: [] } });
});

test('it asks Google for a file that nixie did not make, across every drive the user belongs to', async () => {
  const ctx = await setupTest();

  const requests: URL[] = [];

  network.use(
    http.get('https://www.googleapis.com/drive/v3/files', (info) => {
      requests.push(new URL(info.request.url));

      return HttpResponse.json({
        files: [
          {
            id: 'f1',
            name: 'Tax return 2025',
            mimeType: 'text/plain',
            modifiedTime: '2026-11-20T09:01:00.000Z',
          },
        ],
      });
    }),
  );

  const outcome = await ctx.runGoogleSearch({ query: 'Tax' });

  expect([outcome, requests.map((url) => Object.fromEntries(url.searchParams))]).toMatchObject([
    { status: 'ok', record: { files: [{ name: 'Tax return 2025' }] } },
    [{ corpora: 'allDrives', includeItemsFromAllDrives: 'true', supportsAllDrives: 'true' }],
  ]);
});

test('it asks Google for a file that nixie did not make with no restriction to the files nixie made', async () => {
  const ctx = await setupTest();

  const queries: string[] = [];

  network.use(
    http.get('https://www.googleapis.com/drive/v3/files', (info) => {
      queries.push(new URL(info.request.url).searchParams.get('q') ?? '');

      return HttpResponse.json({
        files: [
          {
            id: 'f1',
            name: 'Tax return 2025',
            mimeType: 'text/plain',
            modifiedTime: '2026-11-20T09:01:00.000Z',
          },
        ],
      });
    }),
  );

  const outcome = await ctx.runGoogleSearch({ query: 'Tax' });

  expect([outcome, queries]).toMatchObject([
    { status: 'ok', record: { files: [{ name: 'Tax return 2025' }] } },
    [expect.not.stringContaining('appProperties')],
  ]);
});

test('it answers an old drive.file grant with the files nixie made, and finds no other file', async () => {
  const ctx = await setupTest();

  ctx.site.drive.scope = 'drive.file';

  ctx.site.drive.seed({ name: 'Tax return 2025', text: 'Filed in March' });
  ctx.site.drive.seed({ name: 'Tax notes', text: 'x', appProperties: { nixie: 'a' } });

  const outcome = await ctx.runSearch({ query: 'Tax' });

  expect(outcome).toMatchObject({ status: 'ok', record: { files: [{ name: 'Tax notes' }] } });
});

test('it asks Google for the files in a folder, and the folders show as folders', async () => {
  const ctx = await setupTest();

  const queries: string[] = [];

  network.use(
    http.get('https://www.googleapis.com/drive/v3/files', (info) => {
      queries.push(new URL(info.request.url).searchParams.get('q') ?? '');

      return HttpResponse.json({
        files: [
          {
            id: 'f1',
            name: 'Lisbon',
            mimeType: 'application/vnd.google-apps.folder',
            modifiedTime: '2026-11-20T09:01:00.000Z',
          },
        ],
      });
    }),
  );

  const outcome = await ctx.runGoogleSearch({ folder: 'k3x9m2p7qa.trips1' });

  expect([outcome, queries]).toMatchObject([
    { status: 'ok', result: { files: [{ file: 'k3x9m2p7qa.f1', type: 'folder' }] } },
    ["trashed = false and 'trips1' in parents"],
  ]);
});

test('it searches inside a folder when it gets a query and a folder', async () => {
  const ctx = await setupTest();

  const folder = ctx.site.drive.seed({
    name: 'Trips',
    mimeType: 'application/vnd.google-apps.folder',
  });

  ctx.site.drive.seed({ name: 'Lisbon plan', text: 'x', parentID: folder.id });
  ctx.site.drive.seed({ name: 'Rome plan', text: 'x' });

  const outcome = await ctx.runSearch({ query: 'plan', folder: `k3x9m2p7qa.${folder.id}` });

  expect(outcome).toMatchObject({ status: 'ok', record: { files: [{ name: 'Lisbon plan' }] } });
});

test('it refuses a call with neither a query nor a folder', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.runSearch({});

  expect(outcome).toMatchObject({ status: 'error' });
});

test('it escapes a quote in the query, so the text cannot widen the search', async () => {
  const ctx = await setupTest();

  await ctx.runSearch({ query: "x' or name contains '" });

  const request = decodeURIComponent(ctx.site.drive.requests[0] ?? '').replaceAll('+', ' ');

  expect(request).toContain(String.raw`name contains 'x\' or name contains \''`);
});

test('it leaves a trashed file out', async () => {
  const ctx = await setupTest();

  ctx.site.drive.seed({ name: 'Old plan', isTrashed: true });

  const outcome = await ctx.runSearch({ query: 'plan' });

  expect(outcome).toMatchObject({ status: 'ok', result: { files: [] } });
});

test('it passes the token of the next page back as after', async () => {
  const ctx = await setupTest();

  ctx.site.drive.seed({ name: 'Plan one', text: 'x' });
  ctx.site.drive.seed({ name: 'Plan two', text: 'x' });

  const first = await ctx.runSearch({ query: 'plan', limit: 1 });

  const next = first.status === 'ok' ? first.result['next'] : null;

  expect(next).toBe('k3x9m2p7qa.1');

  const second = await ctx.runSearch({
    query: 'plan',
    limit: 1,
    after: typeof next === 'string' ? next : '',
  });

  expect(second).toMatchObject({
    status: 'ok',
    record: { files: [{ name: 'Plan one' }], next: null },
  });
});

test('it refuses an answer from Google that is an error', async () => {
  const ctx = await setupTest();

  ctx.site.drive.failures.push({ line: 'GET /drive/v3/files', status: 500 });

  const outcome = await ctx.runSearch({ query: 'plan' });

  expect(outcome).toMatchObject({
    status: 'error',
    failure: { code: 'failed', status: 500, detail: 'Google answered backendError' },
  });
});
