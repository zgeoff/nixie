import { expect, test } from 'bun:test';
import { createTestClient, sendClientMessage, startE2ENixie } from '@heynixie/server/test-utils';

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

test('it answers spend.read with no stop when the config has no spendStop section', async () => {
  const ctx = await setupTest();
  const read = await ctx.api.client.spend.read({});

  expect(read).toStrictEqual({
    state: 'clear',
    routes: [],
    providers: [],
  });
});

test('it answers spend.counts with no counts when the config has no spendStop section', async () => {
  const ctx = await setupTest();
  const counts = await ctx.api.client.spend.counts({});

  expect(counts).toStrictEqual({
    providers: [],
    routes: [],
    display: null,
  });
});

test('it answers spend.raise with no stop when the config has no spendStop section', async () => {
  const ctx = await setupTest();
  const raised = await ctx.api.client.spend.raise({ start: '2026-11-13', turns: 10 });

  expect(raised).toStrictEqual({ state: 'clear' });
});
