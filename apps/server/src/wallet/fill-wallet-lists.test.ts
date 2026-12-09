import { expect, test } from 'bun:test';
import { actionSettlers } from '@heynixie/actions';
import { fillWalletLists } from './fill-wallet-lists';

test('it empties the list of settlers that the wallet adds to', () => {
  actionSettlers.add('wallet', {
    probeNotReached: () => Promise.resolve(false),
    probeUnconfirmed: () => Promise.resolve(false),
    writeUnconfirmed: () => Promise.resolve(),
    probeRetryRefused: () => Promise.resolve(false),
    writeAnswered: () => Promise.resolve(),
  });

  fillWalletLists();

  expect(actionSettlers.list()).toStrictEqual([]);
});
