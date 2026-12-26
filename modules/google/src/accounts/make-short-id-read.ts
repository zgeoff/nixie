import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import type { AccountID, GoogleOptions, GoogleScope } from '../types.ts';

export type ReadAccountShortID = (
  tx: Pick<ReadTx<GoogleScope>, 'wired'>,
  accountID: AccountID,
) => Promise<string>;

// The ID that names an account to a reader, where its address would say too much.
export function makeShortIDRead(options: Pick<GoogleOptions, 'readShortID'>): ReadAccountShortID {
  return async (tx, accountID) => {
    const shortID = await options.readShortID(tx.wired, {
      type: ACCOUNT_SUBJECT_TYPE,
      id: accountID,
    });

    invariant(shortID !== null, 'an account gets its short ID with its first event');

    return shortID;
  };
}
