import { readLiveAddressRefs, readOwnerAddress } from '@heynixie/connections/runtime';
import type { Log, WriteTransaction } from '@heynixie/log/records';
import { buildTransactionLog } from '@heynixie/log/records';

// As in the owner policy, turning access off keeps the account identity. Forget removes it.
export async function readOwnerEmails(log: Log, tx: WriteTransaction): Promise<readonly string[]> {
  const current = buildTransactionLog(log, tx);

  const refs = await readLiveAddressRefs(tx);
  const addresses = await Promise.all(refs.map((ref) => readOwnerAddress(current, ref)));

  return addresses.filter((address) => address !== null);
}
