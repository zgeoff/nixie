// The bytes of text that is exactly their base64url with no padding, and null for any other text. The
// decoder also takes white space, padding and spare bits, so two texts could name the same bytes.
export function parseBase64url(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    const bytes = Uint8Array.fromBase64(text, { alphabet: 'base64url' });

    return bytes.toBase64({ alphabet: 'base64url', omitPadding: true }) === text ? bytes : null;
  } catch {
    return null;
  }
}
