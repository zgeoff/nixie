import type { ReadTx } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { toMailAddress } from '../addresses/to-mail-address.ts';
import type { MailOptions, MailScope } from '../types.ts';

// Whether the sender is one of your own addresses. A stranger writes the From line, so an address that
// the list can't read is nobody's, and never keeps the poll from going on.
export async function readIsYours(
  tx: Pick<ReadTx<MailScope>, 'wired'>,
  from: string,
  options: Pick<MailOptions, 'isYours'>,
): Promise<boolean> {
  const address = toMailAddress(from);

  if (address === null) {
    return false;
  }

  const listed = await toSettledResult(options.isYours(tx.wired, { kind: 'address', id: address }));

  return listed.status === 'fulfilled' && listed.value !== null;
}
