import type { ReadTx } from '@heynixie/kernel';
import type { OutgoingText, TextsScope } from '../types.ts';

// The same for two sends of the same words to the same number, and it shows neither.
export function buildTextDigest(
  tx: Pick<ReadTx<TextsScope>, 'fingerprint'>,
  text: Pick<OutgoingText, 'to' | 'body'>,
): string {
  return tx.fingerprint(JSON.stringify([text.to, text.body]));
}
