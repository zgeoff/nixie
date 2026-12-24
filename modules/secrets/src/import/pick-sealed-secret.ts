import type { SealedValue } from '../stored/types.ts';
import { toPlainBase64url } from './to-plain-base64url.ts';
import type { EarlierSealed } from './types.ts';

// An IV of 12 bytes and a tag of 16, with at least 1 byte between them.
const SHORTEST_SEALED_BYTES = 29;

// A sealed value as nixie keeps it, or null for one that nothing could ever open here.
export function pickSealedSecret(sealed: EarlierSealed): SealedValue | null {
  const text = toPlainBase64url(sealed.value);

  return text === null ||
    Buffer.from(text, 'base64url').length < SHORTEST_SEALED_BYTES ||
    sealed.boundTo === '' ||
    sealed.keyID === ''
    ? null
    : { text, boundTo: sealed.boundTo };
}
