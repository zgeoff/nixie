import { expect, test } from 'bun:test';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';

async function setupTest() {
  const api = await startTestAPI();
  const owner = await createDeviceSession(api.context, 'laptop');

  return { api, client: buildTestClient(api.url, owner.token, 'https://nixie.example.org') };
}

test('#read answers that no stop stands when no spend feature is mounted', async () => {
  const ctx = await setupTest();
  const read = await ctx.client.spend.read({});

  expect(read).toStrictEqual({
    state: 'clear',
    routes: [],
    providers: [],
  });
});

test('#counts answers no counts when no spend feature is mounted', async () => {
  const ctx = await setupTest();
  const counts = await ctx.client.spend.counts({});

  expect(counts).toStrictEqual({
    providers: [],
    routes: [],
    display: null,
  });
});

test('#raise answers that no stop stands when no spend feature is mounted', async () => {
  const ctx = await setupTest();
  const raised = await ctx.client.spend.raise({ start: '2026-11-13', turns: 5 });

  expect(raised).toStrictEqual({ state: 'clear' });
});

test('#setCount answers that no stop stands when no spend feature is mounted', async () => {
  const ctx = await setupTest();

  const counted = await ctx.client.spend.setCount({
    route: 'plan',
    period: 'day',
    start: '2026-11-13',
    dollars: 1,
  });

  expect(counted).toStrictEqual({ state: 'clear' });
});

test('it refuses spend.read from a caller with no session when no spend feature is mounted', async () => {
  const ctx = await setupTest();

  const client = buildTestClient(ctx.api.url, 'no-such-token', 'https://nixie.example.org');
  const answer = client.spend.read({});

  await Promise.allSettled([answer]);

  expect(answer).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});
