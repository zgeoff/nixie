// A keyed hex digest of the text, over its UTF-16 code units, so two texts that differ only in a
// lone surrogate keep different digests.
export function buildTextDigest(
  fingerprint: (purpose: string, bytes: Uint8Array) => Uint8Array,
  purpose: string,
  text: string,
): string {
  const bytes = fingerprint(purpose, Buffer.from(text, 'utf16le'));

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
