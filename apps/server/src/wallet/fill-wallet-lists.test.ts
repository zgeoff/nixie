import { expect, onTestFinished, test } from 'bun:test';
import { featureBudgets } from '@heynixie/policy/budget';
import { collectToolGroupLines, featureToolGroups } from '@heynixie/tools/groups';
import { fillWalletLists } from './fill-wallet-lists';

function setupTest() {
  onTestFinished(() => {
    featureBudgets.clear();
    featureToolGroups.set([]);
  });

  return {
    readLineIDs: () =>
      collectToolGroupLines(['wallet.read'], [], {
        ownerName: 'Robin',
        serverDescriptions: {},
      }).map((line) => line.id),
  };
}

test('it lists a wallet group for the prompt when the wallet is on', () => {
  const ctx = setupTest();

  fillWalletLists({ wallet: {} });

  expect(ctx.readLineIDs()).toStrictEqual(['wallet']);
});

test('it lists no wallet group when the wallet is off', () => {
  const ctx = setupTest();

  fillWalletLists({ wallet: {} });
  fillWalletLists({});

  expect(ctx.readLineIDs()).toStrictEqual([]);
});

test('it reserves the start of a card budget ID whether the wallet is on or not', () => {
  setupTest();
  fillWalletLists({});

  expect(featureBudgets.listReservedPrefixes()).toStrictEqual(['card-']);
});
