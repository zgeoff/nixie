import type { ReadTx } from '@heynixie/kernel';
import { readAccounts } from '../state/read-accounts.ts';
import type { GoogleScope, Permission } from '../types.ts';

// Whether an account that is on has the permission, so a tool that needs it shows.
export async function readIsOffered(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'nowMs' | 'readPayloads'>,
  permission: Permission,
): Promise<boolean> {
  const accounts = await readAccounts(tx);

  return accounts.some((account) => account.isOn && account.permissions[permission] === 'granted');
}
