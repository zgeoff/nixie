import { expect, test } from 'bun:test';
import {
  createTestClient,
  seedSpendRouteHold,
  sendClientMessage,
  startE2ENixie,
} from '@heynixie/server/test-utils';

async function setupTest() {
  // a config with no spendStop section
  const nixie = await startE2ENixie({});

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  return { nixie, api };
}

test('it leaves spend out of the features that nixie.read reports when the config has no spendStop section', async () => {
  const ctx = await setupTest();
  const read = await ctx.api.client.nixie.read();

  expect(read.features).not.toContain('spend');
});

test('it still runs a turn when the config has no spendStop section', async () => {
  const ctx = await setupTest();

  ctx.nixie.model.addReplies({ text: 'Plum-reply-4SP1' });

  const reply = await sendClientMessage(
    ctx.api.client,
    { text: 'Quince-message-7SP2' },
    'Plum-reply-4SP1',
    { timeoutMs: 30_000 },
  );

  expect(reply).toBeDefined();
});

test.each(['read', 'counts'] as const)(
  'it answers FEATURE_OFF to spend.%s when the config has no spendStop section',
  async (procedure) => {
    const ctx = await setupTest();

    const answer = ctx.api.client.spend[procedure]();

    await Promise.allSettled([answer]);

    await expect(answer).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'spend' } });
  },
);

test('it answers FEATURE_OFF to spend.raise when the config has no spendStop section', async () => {
  const ctx = await setupTest();

  const raised = ctx.api.client.spend.raise({ start: '2026-11-13', turns: 10 });

  await Promise.allSettled([raised]);

  await expect(raised).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'spend' } });
});

test('it answers the owner while the log holds a standing route hold of the conversation, when the config has no spendStop section', async () => {
  const nixie = await startE2ENixie({});

  await seedSpendRouteHold(nixie, { taskID: 'conversation', route: 'plum-route' });

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  nixie.model.addReplies({ text: 'Plum-reply-6SP3' });

  const reply = await sendClientMessage(
    api.client,
    { text: 'Quince-message-9SP4' },
    'Plum-reply-6SP3',
    {
      timeoutMs: 30_000,
    },
  );

  expect(reply).toBeDefined();
});
