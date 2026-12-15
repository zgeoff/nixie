import { expect, onTestFinished, test } from 'bun:test';
import { collectToolGroupLines, featureToolGroups } from '@heynixie/tools/groups';
import { fillToolGroups } from './fill-tool-groups';
import { serverFeatures } from './server-features';

function setupTest() {
  onTestFinished(() => {
    featureToolGroups.set([]);
  });

  return {
    readLines: () =>
      collectToolGroupLines(['wallet.read', 'call.ring'], [], {
        ownerName: 'Robin',
        serverDescriptions: {},
      }),
  };
}

test('it lists the calls and wallet groups for the prompt when both features are on', () => {
  const ctx = setupTest();

  fillToolGroups({ voice: {} }, serverFeatures.collectBeforeLog(['wallet']).toolGroups);

  expect(ctx.readLines()).toStrictEqual([
    { id: 'calls', text: 'ring Robin for a voice call when something needs them now.' },
    {
      id: 'wallet',
      text: 'your payment cards in the vault, to see their budgets and purchases.',
    },
  ]);
});

test('it lists no group of a feature that is off', () => {
  const ctx = setupTest();

  fillToolGroups({ voice: {} }, serverFeatures.collectBeforeLog(['wallet']).toolGroups);
  fillToolGroups({}, serverFeatures.collectBeforeLog([]).toolGroups);

  expect(ctx.readLines()).toStrictEqual([]);
});
