const MIN_PRF_BYTES = 32;

// The key that a passkey's PRF output makes for one entry: HKDF-SHA256 over the output, with the
// entry's salt and ID, so no two entries share a wrapping key. It throws on an output that is not
// base64url, and on one shorter than 32 bytes, which would make a key of too few values.
export async function deriveWrappingKey(
  output: string,
  salt: string,
  entryID: string,
): Promise<CryptoKey> {
  const encoder = new TextEncoder();

  const bytes = Uint8Array.fromBase64(output, { alphabet: 'base64url' });

  if (bytes.length < MIN_PRF_BYTES) {
    throw new Error(`a PRF output has ${bytes.length} bytes, and needs at least ${MIN_PRF_BYTES}`);
  }

  const material = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode(salt),
      info: encoder.encode(`nixie vault lock:${entryID}`),
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
