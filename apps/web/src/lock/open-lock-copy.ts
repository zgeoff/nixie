const ivBytes = 12;

// Opens a wrapped lock private key and returns its PKCS8 bytes, or null when the key or the bound
// text is not the one it was wrapped with. The caller overwrites the bytes when its call ends.
export async function openLockCopy(
  wrapped: string,
  key: CryptoKey,
  bound: string,
): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const bytes = Uint8Array.fromBase64(wrapped, { alphabet: 'base64url' });

    const plain = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes.subarray(0, ivBytes),
        additionalData: new TextEncoder().encode(bound),
      },
      key,
      bytes.subarray(ivBytes),
    );

    return new Uint8Array(plain);
  } catch {
    return null;
  }
}
