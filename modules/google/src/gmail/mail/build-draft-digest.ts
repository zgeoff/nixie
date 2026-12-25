import type { ReadTx } from '@heynixie/kernel';
import type { GoogleScope } from '../../types.ts';

// Changes with any byte of the draft: its people, its subject, its words and its files.
export function buildDraftDigest(
  tx: Pick<ReadTx<GoogleScope>, 'fingerprint'>,
  raw: Uint8Array,
): string {
  return tx.fingerprint(Buffer.from(raw).toString('latin1'));
}
