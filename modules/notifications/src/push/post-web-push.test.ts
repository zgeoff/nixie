import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createTestBrowser } from '../test-utils/create-test-browser.ts';
import { postWebPush } from './post-web-push.ts';
import type { WebPush } from './post-web-push.ts';

function setupTest() {
  const browser = createTestBrowser('https://push.example.test');
  const signed: string[] = [];
  const requests: { url: string; headers: Headers; body: unknown }[] = [];

  const push: WebPush = {
    payload: {
      text: 'nixie has 3 things for you.',
      link: 'https://nixie.example.org/approvals',
      isLoud: true,
    },
    registration: {
      endpoint: browser.registration.endpoint,
      origin: 'https://push.example.test',
      ...browser.registration.keys,
    },
    timeToLiveSeconds: 3600,
    publicKey: 'the-public-key',
    origin: 'https://nixie.example.org',
    nowMs: Date.parse('2031-03-05T09:00:00Z'),
  };

  return {
    browser,
    push,
    signed,
    requests,
    post: (answer: Response, change: Partial<WebPush> = {}) =>
      postWebPush(
        { ...push, ...change },
        {
          fetch: (url, init = {}) => {
            requests.push({ url, headers: new Headers(init.headers), body: init.body });

            return Promise.resolve(answer);
          },
          sign: (bytes) => {
            signed.push(new TextDecoder().decode(bytes));

            return Promise.resolve(Uint8Array.of(1, 2, 3));
          },
          signal: new AbortController().signal,
        },
      ),
  };
}

test('it posts a push that the browser reads, signed for its push service', async () => {
  const ctx = setupTest();

  const result = await ctx.post(new Response(null, { status: 201 }));

  const [request] = ctx.requests;
  const [claims] = ctx.signed;

  invariant(request?.body instanceof Uint8Array, 'the push has a body');

  expect({
    result,
    url: request.url,
    headers: Object.fromEntries(request.headers.entries()),
    read: ctx.browser.readPush(request.body),
    claims: claims
      ?.split('.')
      .map((part): unknown => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))),
  }).toStrictEqual({
    result: 'sent',
    url: ctx.browser.registration.endpoint,
    headers: {
      authorization: `vapid t=${claims ?? ''}.AQID, k=the-public-key`,
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '3600',
      urgency: 'high',
    },
    read: {
      text: 'nixie has 3 things for you.',
      link: 'https://nixie.example.org/approvals',
      isLoud: true,
    },
    claims: [
      { typ: 'JWT', alg: 'ES256' },
      {
        aud: 'https://push.example.test',
        exp: Date.parse('2031-03-05T21:00:00Z') / 1000,
        sub: 'https://nixie.example.org',
      },
    ],
  });
});

test('it keeps the text of the push out of the request', async () => {
  const ctx = setupTest();

  await ctx.post(new Response(null, { status: 201 }));

  const body = ctx.requests[0]?.body;

  invariant(body instanceof Uint8Array, 'the push has a body');

  expect(Buffer.from(body).toString('latin1')).not.toContain('things for you');
});

test('it asks for low urgency for a silent push', async () => {
  const ctx = setupTest();

  await ctx.post(new Response(null, { status: 201 }), {
    payload: { ...ctx.push.payload, isLoud: false },
  });

  expect(ctx.requests[0]?.headers.get('urgency')).toBe('low');
});

test('it names no address of a nixie that has no https', async () => {
  const ctx = setupTest();

  await ctx.post(new Response(null, { status: 201 }), { origin: 'http://localhost:4000' });

  const claims = Buffer.from(ctx.signed[0]?.split('.')[1] ?? '', 'base64url').toString('utf8');

  expect(claims).not.toContain('sub');
});

test.each([404, 410])(
  'it says that a browser is gone when the service answers %d',
  async (status) => {
    const ctx = setupTest();

    const result = await ctx.post(new Response(null, { status }));

    expect(result).toBe('gone');
  },
);

test.each([
  { title: 'the wait that it names', retryAfter: '7', waitMs: 7000 },
  { title: '30 seconds when it names none', retryAfter: '', waitMs: 30_000 },
])('it asks a busy service again after $title', async (row) => {
  const ctx = setupTest();

  const posting = ctx.post(
    new Response(null, { status: 429, headers: { 'retry-after': row.retryAfter } }),
  );

  await expect(posting).rejects.toMatchObject({
    name: 'SendRefusedError',
    changed: 'nothing',
    canClear: true,
    retryAfterMs: row.waitMs,
  });
});

test.each([
  { status: 400, changed: 'nothing' },
  { status: 403, changed: 'nothing' },
  { status: 302, changed: 'unknown' },
  { status: 500, changed: 'unknown' },
  { status: 503, changed: 'unknown' },
])('it never tries again after $status, which changed $changed', async (row) => {
  const ctx = setupTest();

  await expect(ctx.post(new Response(null, { status: row.status }))).rejects.toMatchObject({
    name: 'SendRefusedError',
    changed: row.changed,
    canClear: false,
  });
});
