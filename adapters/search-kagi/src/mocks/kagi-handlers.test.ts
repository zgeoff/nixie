import { expect, test } from 'bun:test';
import { kagiAPIURL } from './kagi-api-url';
import { kagiStore } from './kagi-store';

test("it answers a request with an unknown key with 401 and the error envelope of Kagi's spec", async () => {
  await kagiStore.keys.create({ key: 'kagi-key-a' });

  const response = await fetch(`${kagiAPIURL}/search`, {
    method: 'POST',
    headers: { authorization: 'Bearer kagi-key-b', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'tide times', workflow: 'search', limit: 10 }),
  });

  const body: unknown = await response.json();

  expect({ status: response.status, body }).toStrictEqual({
    status: 401,
    body: { error: [{ code: '2', message: 'Unauthorized' }] },
  });
});

test.each([
  ['another key', { authorization: 'Bearer kagi-key-b' }],
  ['its key without the scheme', { authorization: 'kagi-key-a' }],
  ['its key under another scheme', { authorization: 'Bot kagi-key-a' }],
  ['a key that only starts with its key', { authorization: 'Bearer kagi-key-ab' }],
  ['an empty bearer key', { authorization: 'Bearer ' }],
  ['no authorization header', {}],
])('it answers a request with %s with 401', async (_, headers) => {
  await kagiStore.keys.create({ key: 'kagi-key-a' });

  const response = await fetch(`${kagiAPIURL}/search`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'tide times', workflow: 'search', limit: 10 }),
  });

  expect(response.status).toBe(401);
});

test('it answers a request with its key with 200', async () => {
  await kagiStore.keys.create({ key: 'kagi-key-a' });

  const response = await fetch(`${kagiAPIURL}/search`, {
    method: 'POST',
    headers: { authorization: 'Bearer kagi-key-a', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'tide times', workflow: 'search', limit: 10 }),
  });

  expect(response.status).toBe(200);
});

test('it answers a request with no query with 400', async () => {
  await kagiStore.keys.create({ key: 'kagi-key-a' });

  const response = await fetch(`${kagiAPIURL}/search`, {
    method: 'POST',
    headers: { authorization: 'Bearer kagi-key-a', 'content-type': 'application/json' },
    body: JSON.stringify({ workflow: 'search', limit: 10 }),
  });

  expect(response.status).toBe(400);
});

test('it answers with at most the limit of the hits it holds for the exact query', async () => {
  await kagiStore.keys.create({ key: 'kagi-key-a' });
  await kagiStore.results.create({ query: 'tides', url: 'https://a.test/', title: 'A' });
  await kagiStore.results.create({ query: 'tides', url: 'https://b.test/', title: 'B' });
  await kagiStore.results.create({ query: 'ferries', url: 'https://c.test/', title: 'C' });

  const response = await fetch(`${kagiAPIURL}/search`, {
    method: 'POST',
    headers: { authorization: 'Bearer kagi-key-a', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'tides', workflow: 'search', limit: 1 }),
  });

  const body: unknown = await response.json();

  expect(body).toStrictEqual({ data: { search: [{ url: 'https://a.test/', title: 'A' }] } });
});

test('it records each request that reaches it, and runs the request hook before it answers', async () => {
  const seen: number[] = [];

  kagiStore.hooks.onRequest = () => {
    seen.push(kagiStore.requests.findMany().length);

    return Promise.resolve();
  };

  await fetch(`${kagiAPIURL}/search`, {
    method: 'POST',
    headers: { authorization: 'Bearer kagi-key-b', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'tide times', workflow: 'search', limit: 10 }),
  });

  expect({ seen, requests: kagiStore.requests.findMany().length }).toStrictEqual({
    seen: [1],
    requests: 1,
  });
});

test('it answers every request with the status that a test sets, even for a known key', async () => {
  await kagiStore.keys.create({ key: 'kagi-key-a' });

  kagiStore.hooks.failWith = 503;

  const response = await fetch(`${kagiAPIURL}/search`, {
    method: 'POST',
    headers: { authorization: 'Bearer kagi-key-a', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'tides', workflow: 'search', limit: 1 }),
  });

  expect(response.status).toBe(503);
});

test('it answers the first requests with the failures that a test queues, and then as usual', async () => {
  await kagiStore.keys.create({ key: 'kagi-key-a' });

  kagiStore.hooks.failFirst = [{ status: 429, retryAfterSeconds: 3 }];

  const request = {
    method: 'POST',
    headers: { authorization: 'Bearer kagi-key-a', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'tides', workflow: 'search', limit: 1 }),
  };

  const first = await fetch(`${kagiAPIURL}/search`, request);
  const second = await fetch(`${kagiAPIURL}/search`, request);

  expect([first.status, first.headers.get('retry-after'), second.status]).toStrictEqual([
    429,
    '3',
    200,
  ]);
});
