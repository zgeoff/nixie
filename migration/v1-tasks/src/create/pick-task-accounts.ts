import type { AccountPin } from '../types';
import type { TaskAccounts } from './types';

export function pickTaskAccounts(
  pins: readonly AccountPin[],
  usableIDs: ReadonlySet<string>,
): TaskAccounts {
  if (pins.length === 0) {
    return { accounts: null, lostHolds: [] };
  }

  const accounts = new Set<string>();
  const missing = new Set<string>();

  for (const pin of pins) {
    if (pin.accounts === null) {
      for (const id of usableIDs) {
        accounts.add(id);
      }

      continue;
    }

    for (const account of pin.accounts) {
      if (account.accountID === null || !usableIDs.has(account.accountID)) {
        missing.add(account.shortID);
      } else {
        accounts.add(account.accountID);
      }
    }
  }

  return {
    accounts: [...accounts],
    lostHolds:
      missing.size === 0
        ? []
        : [
            `the ${missing.size === 1 ? 'account' : 'accounts'} ${[...missing].join(', ')}, which didn't come over or ${missing.size === 1 ? 'is' : 'are'} turned off`,
          ],
  };
}
