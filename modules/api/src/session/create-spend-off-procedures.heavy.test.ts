import { expect, test } from 'bun:test';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';

async function setupTest() {
  const api = await startTestAPI();
  const owner = await createDeviceSession(api.context, 'laptop');

  return { api, client: buildTestClient(api.url, owner.token, 'https://nixie.example.org') };
}

test('#read answers FEATURE_OFF when no spend feature is mounted', async () => {
  const ctx = await setupTest();

  const read = ctx.client.spend.read();

  await Promise.allSettled([read]);

  await expect(read).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'spend' } });
});

test('#counts answers FEATURE_OFF when no spend feature is mounted', async () => {
  const ctx = await setupTest();

  const counts = ctx.client.spend.counts();

  await Promise.allSettled([counts]);

  await expect(counts).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'spend' } });
});

test('#raise answers FEATURE_OFF when no spend feature is mounted', async () => {
  const ctx = await setupTest();

  const raised = ctx.client.spend.raise({ start: '2026-11-13', turns: 5 });

  await Promise.allSettled([raised]);

  await expect(raised).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'spend' } });
});

test('#setCount answers FEATURE_OFF when no spend feature is mounted', async () => {
  const ctx = await setupTest();

  const counted = ctx.client.spend.setCount({
    route: 'plan',
    period: 'day',
    start: '2026-11-13',
    dollars: 1,
  });

  await Promise.allSettled([counted]);

  await expect(counted).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'spend' } });
});

test('it refuses spend.read from a caller with no session when no spend feature is mounted', async () => {
  const ctx = await setupTest();

  const client = buildTestClient(ctx.api.url, 'no-such-token', 'https://nixie.example.org');
  const answer = client.spend.read();

  await Promise.allSettled([answer]);

  await expect(answer).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});
