export type WrapKind = 'copy' | 'recovery';

const infos: Readonly<Record<WrapKind, string>> = {
  copy: 'nixie vault lock copy',
  recovery: 'nixie vault recovery',
};

// The key that wraps the lock private key: HKDF-SHA256 over a passkey's PRF output or the recovery
// code, salted with the vault salt. Nothing can export it.
export async function deriveWrapKey(
  material: Uint8Array<ArrayBuffer>,
  salt: string,
  kind: WrapKind,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', material, 'HKDF', false, ['deriveKey']);

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: Uint8Array.fromBase64(salt, { alphabet: 'base64url' }),
      info: new TextEncoder().encode(infos[kind]),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
