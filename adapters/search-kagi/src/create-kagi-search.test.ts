import { expect, test } from 'bun:test';
import { sealedSecretMark } from '@heynixie/kernel';
import type { NetworkRequest } from '@heynixie/kernel';
import { createKagiSearch } from './create-kagi-search.ts';

function setupTest() {
  const requests: { url: string; init: NetworkRequest | undefined }[] = [];
  const state = { answer: () => Response.json({ data: { search: [] } }) };
  const key = { [sealedSecretMark]: true } as const;

  const signal = new AbortController().signal;

  const search = createKagiSearch();

  return {
    state,
    key,
    signal,
    requests,
    readHits: (input: { limit?: number; sites?: string[]; freshness?: 'week' } = {}) =>
      search.readHits(
        { query: 'tide times', limit: 10, sites: [], freshness: null, ...input },
        {
          key,
          signal,
          network: {
            fetch: (url, init) => {
              requests.push({ url, init });

              return Promise.resolve(state.answer());
            },
          },
        },
      ),
  };
}

test('it returns each hit as plain text, dated by the day alone', async () => {
  const ctx = setupTest();

  ctx.state.answer = () =>
    Response.json({
      data: {
        search: [
          {
            title: 'Tide <strong>times</strong> &amp; tables',
            url: 'https://tides.test/quay',
            snippet: 'High at 06:12 on the harbour&#39;s wall.',
            time: '2026-11-06T21:00:00Z',
          },
          { title: 'Harbour walks', url: 'https://walks.test/' },
        ],
      },
    });

  const reply = await ctx.readHits();

  expect(reply).toStrictEqual({
    kind: 'hits',
    hits: [
      {
        title: 'Tide times & tables',
        url: 'https://tides.test/quay',
        snippet: "High at 06:12 on the harbour's wall.",
        date: '2026-11-06',
      },
      { title: 'Harbour walks', url: 'https://walks.test/', snippet: null, date: null },
    ],
  });
});

test('it posts the search to Kagi with the sealed key', async () => {
  const ctx = setupTest();

  await ctx.readHits();

  expect(ctx.requests).toStrictEqual([
    {
      url: 'https://kagi.com/api/v1/search',
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"query":"tide times","workflow":"search","limit":10}',
        secret: ctx.key,
        signal: ctx.signal,
        maxBytes: 2 * 1024 * 1024,
      },
    },
  ]);
});

test('it sends the sites and the freshness as a lens', async () => {
  const ctx = setupTest();

  await ctx.readHits({ limit: 25, sites: ['ferries.test', 'quay.test'], freshness: 'week' });

  expect(ctx.requests[0]?.init?.body).toBe(
    '{"query":"tide times","workflow":"search","limit":25,"lens":{"sites_included":["ferries.test","quay.test"],"time_relative":"week"}}',
  );
});

test.each([
  [
    'a refused key',
    401,
    { error: [{ code: '2', message: 'Unauthorized' }] },
    { kind: 'refused', detail: 'Unauthorized' },
  ],
  ['a fault of its own', 503, 'upstream down', { kind: 'failed', detail: null }],
  ['a rate limit', 429, 'slow down', { kind: 'rate-limited', retryAfterMs: 7000, detail: null }],
  [
    'no results that it can read',
    200,
    { data: null },
    { kind: 'unreadable', detail: 'Kagi answered with results that nixie cannot read' },
  ],
] as const)('it reads %s', async (_, status, body, expected) => {
  const ctx = setupTest();

  ctx.state.answer = () => Response.json(body, { status, headers: { 'retry-after': '7' } });

  const reply = await ctx.readHits();

  expect(reply).toStrictEqual(expected);
});
