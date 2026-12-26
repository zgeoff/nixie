import { expect, test } from 'bun:test';
import type { FrameAnswer } from '../types.ts';
import { answerFrame } from './answer-frame.ts';

function setupTest() {
  const lines: Readonly<Record<string, unknown>>[] = [];
  const asked: unknown[] = [];

  // The page behind each path, or the failure to give one.
  const pages = new Map<string, FrameAnswer | Error>();

  return {
    lines,
    asked,
    pages,
    read: async (path: string, init: RequestInit = {}, origin: string | null = null) => {
      const response = await answerFrame(
        {
          framePages: [
            {
              name: 'beds',
              answer: (at, request) => {
                asked.push([at, request]);

                const page = pages.get(at) ?? null;

                return page instanceof Error ? Promise.reject(page) : Promise.resolve(page);
              },
            },
          ],
          origin,
          log: (event, fields) => {
            lines.push({ event, ...fields });
          },
        },
        new Request(`http://nixie.test/rpc/pages/${path}`, init),
      );

      return {
        status: response.status,
        body: await response.text(),
        headers: Object.fromEntries(response.headers),
      };
    },
  };
}

test('it serves an HTML page that only nixie frames, with its scripts in a sandbox', async () => {
  const ctx = setupTest();

  ctx.pages.set('t1/index.html', {
    body: '<p>ripples é</p>',
    mediaType: 'text/html',
    policy: { images: ['http://nixie.test'] },
  });

  const answer = await ctx.read('beds/t1/index.html?entry');

  expect(answer).toStrictEqual({
    status: 200,
    body: '<p>ripples é</p>',
    headers: {
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy':
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src http://nixie.test; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts",
    },
  });
});

test.each(['image/svg+xml', 'application/xhtml+xml', 'font/woff2'])(
  'it serves %s so that it runs nothing and loads into the frame',
  async (mediaType) => {
    const ctx = setupTest();

    ctx.pages.set('t1/leaf', { body: new Uint8Array([108]), mediaType });

    const answer = await ctx.read('beds/t1/leaf');

    expect(answer).toStrictEqual({
      status: 200,
      body: 'l',
      headers: {
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
        'content-type': mediaType,
        'content-security-policy': "default-src 'none'; sandbox",
        'access-control-allow-origin': '*',
      },
    });
  },
);

test.each([
  ['a path that the feature does not know', 'beds/t9'],
  ['a page that no feature has', 'ponds/t1'],
  ['no page at all', ''],
])('it answers 404 for %s', async (_, path) => {
  const ctx = setupTest();

  const answer = await ctx.read(path);

  expect(answer).toStrictEqual({
    status: 404,
    body: 'not found',
    headers: {
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
});

test('it names its own address to the page, and ignores a forwarded host', async () => {
  const ctx = setupTest();
  const headers = { 'x-forwarded-host': 'weeds.test', 'x-forwarded-proto': 'https' };

  await ctx.read('beds/t1/a%20b.html', { headers });
  await ctx.read('beds/t1', { headers }, 'https://garden.example');

  expect(ctx.asked).toStrictEqual([
    ['t1/a%20b.html', { origin: 'http://nixie.test' }],
    ['t1', { origin: 'https://garden.example' }],
  ]);
});

test('it refuses a method other than GET with 405', async () => {
  const ctx = setupTest();

  const answer = await ctx.read('beds/t1', { method: 'POST' });

  expect({ status: answer.status, allow: answer.headers['allow'], asked: ctx.asked }).toStrictEqual(
    {
      status: 405,
      allow: 'GET',
      asked: [],
    },
  );
});

test('it serves nothing of a page whose policy holds more than an origin, and logs which part', async () => {
  const ctx = setupTest();

  ctx.pages.set('t1', {
    body: '<p>ripples</p>',
    mediaType: 'text/html',
    policy: { scripts: ['https://seeds.example; connect-src *'] },
  });

  const answer = await ctx.read('beds/t1');

  expect({ status: answer.status, body: answer.body, lines: ctx.lines }).toStrictEqual({
    status: 500,
    body: 'the page failed',
    lines: [{ event: 'web.page_policy_refused', page: 'beds', directive: 'script-src' }],
  });
});

test('it answers 500 and logs it when the feature fails', async () => {
  const ctx = setupTest();

  ctx.pages.set('t1', new TypeError('the pond froze'));

  const answer = await ctx.read('beds/t1');

  expect({ status: answer.status, lines: ctx.lines }).toStrictEqual({
    status: 500,
    lines: [{ event: 'web.page_failed', page: 'beds', error: 'TypeError' }],
  });
});
