import { expect, onTestFinished, test } from 'bun:test';
import { featureBudgets } from '@heynixie/policy/budget';
import { fillWalletLists } from './fill-wallet-lists';

function setupTest() {
  onTestFinished(() => {
    featureBudgets.clear();
  });
}

test('it reserves the start of a card budget ID whether the wallet is on or not', () => {
  setupTest();
  fillWalletLists();

  expect(featureBudgets.listReservedPrefixes()).toStrictEqual(['card-']);
});
