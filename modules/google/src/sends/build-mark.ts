import type { ReadTx } from '@heynixie/kernel';
import type { GoogleScope } from '../types.ts';

const MARK_CHARS = 16;

// What a change leaves on an event or a file, so another attempt of the same send finds it done. key is
// the send's, which every attempt shares until Google plainly refuses one.
export function buildMark(tx: Pick<ReadTx<GoogleScope>, 'fingerprint'>, key: string): string {
  return tx.fingerprint(key).slice(0, MARK_CHARS);
}
