import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import type { AccountRefusal } from '../accounts/account-refusal.ts';
import { readAccountChoice } from '../accounts/read-account-choice.ts';
import { readSeen } from '../items/read-seen.ts';
import type { Account, GoogleScope, Permission } from '../types.ts';
import type { SettledItem } from './settled-item.ts';

export interface SettledAsk {
  readonly accountID: string | undefined;

  // The item that the call names, or null for a call that names none.
  readonly itemID: string | null;
  readonly permission: Permission;
  readonly isChange: boolean;
  readonly onlyUses: ActionOrigin['onlyUses'];
}

export type Settled =
  | { readonly kind: 'settled'; readonly account: Account; readonly item: SettledItem | null }
  | { readonly kind: 'refused'; readonly refusal: AccountRefusal };

// The account that a call uses, with the saved copy of the item that it names.
export async function readSettled(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'nowMs' | 'readPayload' | 'readPayloads'>,
  ask: SettledAsk,
): Promise<Settled> {
  const { itemID, ...asked } = ask;

  const choice = await readAccountChoice(tx, {
    ...asked,
    itemIDs: itemID === null ? [] : [itemID],
  });

  if (choice.kind === 'refused') {
    return choice;
  }

  if (itemID === null) {
    return { kind: 'settled', account: choice.account, item: null };
  }

  const seen = await readSeen(tx, itemID);

  return seen === null
    ? { kind: 'refused', refusal: { kind: 'unknown-item' } }
    : {
        kind: 'settled',
        account: choice.account,
        item: { googleID: seen.googleID, version: seen.version, facts: { ...seen.facts } },
      };
}
