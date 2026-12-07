// Opens an entry key that the server sealed to the lock public key, under RSA-OAEP with SHA-256 and
// no label, and returns its 32 raw bytes as base64url. Null when the private key does not open it.
export async function openEntryKey(
  sealed: string,
  privateKey: Uint8Array<ArrayBuffer>,
): Promise<string | null> {
  try {
    const opener = await crypto.subtle.importKey(
      'pkcs8',
      privateKey,
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt'],
    );

    const raw = await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      opener,
      Uint8Array.fromBase64(sealed, { alphabet: 'base64url' }),
    );

    return new Uint8Array(raw).toBase64({ alphabet: 'base64url', omitPadding: true });
  } catch {
    return null;
  }
}
