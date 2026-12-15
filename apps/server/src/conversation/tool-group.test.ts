import { expect, test } from 'bun:test';
import { collectToolGroupLines } from '@heynixie/tools/groups';
import { walletToolGroup } from '@heynixie/wallet';
import invariant from 'tiny-invariant';
import { voiceFeature } from '../call/voice-feature';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { toolGroup } from './tool-group';

function setupTest() {
  return { ownerName: 'Robin', serverDescriptions: {}, startServer: startInProcessNixie };
}

test('it keeps enabled and disabled groups separate across interleaved listings', () => {
  const ctx = setupTest();

  const enabled = {
    ...ctx,
    featureGroups: toolGroup.collect([
      ...voiceFeature.provide(),
      toolGroup.provide(walletToolGroup),
    ]),
  };

  const disabled = { ...ctx, featureGroups: toolGroup.collect([]) };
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
