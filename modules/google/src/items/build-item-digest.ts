import type { ReadTx } from '@heynixie/kernel';
import type { GoogleScope, ItemType } from '../types.ts';

export interface GoogleItem {
  readonly type: ItemType;
  readonly accountID: string;
  readonly googleID: string;
}

// What nixie finds an item of Google's by, without keeping Google's ID in the clear.
export function buildItemDigest(
  tx: Pick<ReadTx<GoogleScope>, 'fingerprint'>,
  item: GoogleItem,
): string {
  return tx.fingerprint(JSON.stringify([item.accountID, item.type, item.googleID]));
}
