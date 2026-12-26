import type { AccountPin } from '../types';

export interface TaskAccounts {
  // The accounts that the task is given, or null for a task that v1 held to none, which gets each one
  // that is on.
  readonly accounts: readonly string[] | null;

  // What v1 held the task to and v2 can't, each as a phrase. A task with any arrives paused.
  readonly lostHolds: readonly string[];
}

// v1 held each tool to its own accounts, and v2 holds the whole task. So a task fits only when all its
// tools had the same accounts, and each of those is on in nixie.
export function pickTaskAccounts(
  pins: readonly AccountPin[],
  usableIDs: ReadonlySet<string>,
): TaskAccounts {
  if (pins.length === 0) {
    return { accounts: null, lostHolds: [] };
  }

  const pinned = pins.flatMap((pin) => pin.accounts ?? []);

  const missing = new Set(
    pinned
      .filter((account) => account.accountID === null || !usableIDs.has(account.accountID))
      .map((account) => account.shortID),
  );

  const sets = pins.map((pin) =>
    pin.accounts === null
      ? usableIDs
      : new Set(
          pin.accounts
            .flatMap((account) => account.accountID ?? [])
            .filter((accountID) => usableIDs.has(accountID)),
        ),
  );

  const every = new Set(sets.flatMap((accountIDs) => [...accountIDs]));

  const isEven = sets.every((accountIDs) => accountIDs.size === every.size);

  return {
    accounts: [...every],
    lostHolds: [
      ...(isEven
        ? []
        : [
            `the accounts of each tool (${pins.map((pin) => formatPin(pin)).join('; ')}), because all the tools of a task share its accounts`,
          ]),
      ...(missing.size === 0
        ? []
        : [
            `the ${missing.size === 1 ? 'account' : 'accounts'} ${[...missing].join(', ')}, which didn't come over or ${missing.size === 1 ? 'is' : 'are'} turned off`,
          ]),
    ],
  };
}

function formatPin(pin: AccountPin): string {
  if (pin.accounts === null) {
    return `${pin.tool}: any`;
  }

  const named = pin.accounts.map((account) => account.shortID).join(', ');

  return `${pin.tool}: ${named === '' ? 'none' : named}`;
}
