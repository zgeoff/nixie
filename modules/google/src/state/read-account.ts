import type { ReadTx } from '@heynixie/kernel';
import type { Account, GoogleScope } from '../types.ts';
import { readAccounts } from './read-accounts.ts';

// The account, or null for an ID that names none or one that you forgot.
export async function readAccount(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'nowMs' | 'readPayloads'>,
  accountID: string,
): Promise<Account | null> {
  const accounts = await readAccounts(tx);

  return accounts.find((account) => account.accountID === accountID) ?? null;
}
