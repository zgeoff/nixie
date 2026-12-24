import { parseBase64url } from '../key-holder/parse-base64url.ts';

// The one spelling that nixie keeps of base64url text, with no padding, or null for any other text.
// An earlier nixie ended some of its texts with padding.
export function toPlainBase64url(text: string): string | null {
  const plain = text.replace(/={1,2}$/u, '');

  return parseBase64url(plain) === null ? null : plain;
}
