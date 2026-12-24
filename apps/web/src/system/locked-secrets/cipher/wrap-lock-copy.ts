const ivBytes = 12;

// Encrypts the private half of the lock's key pair, in the form that nixie stores and never opens: a
// 12-byte IV, then the AES-256-GCM ciphertext and tag, bound to a credential ID or to `recovery`.
export async function wrapLockCopy(
  privateKey: Uint8Array<ArrayBuffer>,
  key: CryptoKey,
  bound: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(ivBytes));

  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(bound) },
    key,
    privateKey,
  );

  const bytes = new Uint8Array(ivBytes + sealed.byteLength);

  bytes.set(iv);
  bytes.set(new Uint8Array(sealed), ivBytes);

  return bytes.toBase64({ alphabet: 'base64url', omitPadding: true });
}
