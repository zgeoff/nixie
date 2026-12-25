import { expect, onTestFinished, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startWebAPI } from './start-web-api.ts';

function setupTest() {
  const asked: string[] = [];

  const api = startWebAPI((address) => {
    asked.push(address);
  });

  onTestFinished(api.stop);

  return {
    asked,
    ask: (address: string, init: RequestInit = {}) => {
      const url = new URL(address);

      const standIn = api.standIns[url.origin];

      invariant(standIn !== undefined, `nothing stands in for ${url.origin}`);

      return fetch(new URL(url.pathname, standIn), { ...init, redirect: 'manual' });
    },
  };
}

test('it says each address that a request reached', async () => {
  const ctx = setupTest();

  const answer = await ctx.ask('https://tides.example/away');

  expect([answer.headers.get('location'), ctx.asked]).toStrictEqual([
    'https://harbour.example/hours',
    ['https://tides.example/away'],
  ]);
});

test.each([
  ['a-key', 200],
  ['refused-key', 401],
  ['limited-key', 429],
])('it answers a search under the key %s with the status %i', async (key, status) => {
  const ctx = setupTest();

  const answer = await ctx.ask('https://kagi.com/api/v1/search', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
    body: '{"query":"tides"}',
  });

  expect(answer.status).toBe(status);
});
