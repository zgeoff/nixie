import { isUseAllowed } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import { readAccounts } from '../state/read-accounts.ts';
import type { Account, GoogleScope, Permission } from '../types.ts';
import type { AccountRefusal } from './account-refusal.ts';

export interface AccountAsk {
  readonly accountID?: string | undefined;

  // The items that the call names, by nixie's IDs.
  readonly itemIDs?: readonly string[];
  readonly permission: Permission;

  // A read of an account whose sign-in ended goes on to its attempt, which refuses it and counts it.
  readonly isChange: boolean;
  readonly onlyUses: ActionOrigin['onlyUses'];
}

export type AccountChoice =
  | { readonly kind: 'chosen'; readonly account: Account }
  | { readonly kind: 'refused'; readonly refusal: AccountRefusal };

// Settles which account a call uses: the one of its items, or else the one it names, or else the only
// one that fits. An account that the work may not use reads as one that isn't there.
export async function readAccountChoice(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'nowMs' | 'readPayloads'>,
  ask: AccountAsk,
): Promise<AccountChoice> {
  const items = await readItemAccounts(tx, ask.itemIDs ?? []);

  if (items.kind === 'refused') {
    return items;
  }

  const every = await readAccounts(tx);

  const accounts = every.filter((account) =>
    isUseAllowed(ask.onlyUses, { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID }),
  );

  const named = items.accountID ?? ask.accountID;

  const fitting =
    named === undefined
      ? accounts.filter((account) => findUnfit(account, ask.permission) === null)
      : accounts.filter((account) => account.accountID === named);

  // With none that fits, the first that is on says why, or else the first.
  const reachable =
    fitting.length > 0 || named !== undefined
      ? fitting
      : [accounts.find((account) => account.isOn) ?? accounts[0]].flatMap((one) => one ?? []);

  const [account, ...others] = reachable;

  if (account === undefined) {
    return { kind: 'refused', refusal: { kind: 'no-account' } };
  }

  if (others.length > 0) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'choose-account',
        accounts: reachable.map((one) => ({ accountID: one.accountID, address: one.address })),
      },
    };
  }

  const unfit = findUnfit(account, ask.permission);

  if (unfit !== null) {
    return { kind: 'refused', refusal: unfit };
  }

  return ask.isChange && account.state === 'ended'
    ? { kind: 'refused', refusal: { kind: 'sign-in-again', accountID: account.accountID } }
    : { kind: 'chosen', account };
}

type ItemAccounts =
  | { readonly kind: 'read'; readonly accountID: string | undefined }
  | { readonly kind: 'refused'; readonly refusal: AccountRefusal };

async function readItemAccounts(
  tx: Pick<ReadTx<GoogleScope>, 'db'>,
  itemIDs: readonly string[],
): Promise<ItemAccounts> {
  const asked = new Set(itemIDs);

  if (asked.size === 0) {
    return { kind: 'read', accountID: undefined };
  }

  const rows = await tx.db
    .selectFrom('google_items')
    .select('account_id')
    .where('item_id', 'in', [...asked])
    .where('event_id', 'is not', null)
    .execute();

  if (rows.length < asked.size) {
    return { kind: 'refused', refusal: { kind: 'unknown-item' } };
  }

  const accountIDs = new Set(rows.map((row) => row.account_id));

  return accountIDs.size === 1
    ? { kind: 'read', accountID: rows[0]?.account_id }
    : { kind: 'refused', refusal: { kind: 'mixed-accounts' } };
}

function findUnfit(account: Account, permission: Permission): AccountRefusal | null {
  const accountID = account.accountID;

  if (!account.isOn) {
    return { kind: 'account-off', accountID };
  }

  const state = account.permissions[permission];

  return state === 'granted' ? null : { kind: 'not-granted', accountID, permission, why: state };
}
