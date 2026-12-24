type WrapKind = 'copy' | 'recovery';

const infos: Readonly<Record<WrapKind, string>> = {
  copy: 'nixie vault lock copy',
  recovery: 'nixie vault recovery',
};

// The key that encrypts a copy of the private half: HKDF-SHA256 over what a passkey derived or over the
// recovery code, with the lock's salt. Nothing can export it. The labels never change, because a copy
// made under one opens under no other.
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
