import { expect, test } from 'bun:test';
import { collectToolGroupLines } from '@heynixie/tools/groups';
import invariant from 'tiny-invariant';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { buildToolGroups } from './build-tool-groups';
import { collectProviders } from './collect-providers';
import { serverProviders } from './server-providers';

function setupTest() {
  return { ownerName: 'Robin', serverDescriptions: {}, startServer: startInProcessNixie };
}

test('it lists another provider’s group after the existing groups', () => {
  const ctx = setupTest();

  const catalogue = {
    ...serverProviders,
    search: {
      toolGroup: { id: 'catalogue', names: ['catalogue.'], buildText: () => 'look up a book.' },
    },
  };

  const providers = collectProviders(['search', 'wallet'], catalogue);
  const featureGroups = buildToolGroups(providers);

  const lines = collectToolGroupLines(['catalogue.find', 'wallet.read'], [], {
    ...ctx,
    featureGroups,
  });

  expect(lines.map((line) => line.id)).toStrictEqual(['wallet', 'catalogue']);
});

test('it keeps enabled and disabled groups separate across interleaved listings', () => {
  const ctx = setupTest();
  const enabled = { ...ctx, featureGroups: buildToolGroups(collectProviders(['wallet', 'voice'])) };
  const disabled = { ...ctx, featureGroups: buildToolGroups(collectProviders([])) };
  const names = ['wallet.read', 'call.ring'];

  const lines = [
    { id: 'calls', text: 'ring Robin for a voice call when something needs them now.' },
    { id: 'wallet', text: 'your payment cards in the vault, to see their budgets and purchases.' },
  ];

  expect(
    [enabled, disabled, enabled].map((context) => collectToolGroupLines(names, [], context)),
  ).toStrictEqual([lines, [], lines]);
});

test('it keeps the wallet prompt on the first server after starting a second without it', async () => {
  const ctx = setupTest();

  const first = await ctx.startServer({
    features: ['computer'],
    extraConfig: ['vault: {}', 'wallet: {}'],
    isLoopToolSearch: true,
  });

  const active = await createTestClient(first);
  const second = await ctx.startServer({ isLoopToolSearch: true });

  await second.waitForLogEvent('ready');

  first.guest.addReplies({ text: 'Amber.' });

  await sendClientMessage(active.client, { text: 'Name a warm colour.' }, 'Amber.');

  const firstFrame = first.guest.received[0]?.frame;

  invariant(firstFrame?.type === 'turn');

  expect(firstFrame.systemPrompt).toContain(
    'your payment cards in the vault, to see their budgets and purchases.',
  );
});
