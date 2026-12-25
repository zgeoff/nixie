import type { ReadTx } from '@heynixie/kernel';
import type { MailScope } from '../types.ts';

// A keyed digest of a Message-ID, so a table tells which mail answers which and shows no ID.
export function toMessageDigest(
  tx: Pick<ReadTx<MailScope>, 'fingerprint'>,
  messageID: string,
): string {
  return tx.fingerprint(messageID.trim().toLowerCase());
}
