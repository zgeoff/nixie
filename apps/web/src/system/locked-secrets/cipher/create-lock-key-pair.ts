import type { KeyBytes } from '../types.ts';

export interface LockKeyPair {
  // SubjectPublicKeyInfo, as base64url.
  readonly publicKey: string;
  readonly privateKey: KeyBytes;
}

// Makes the key pair of the locks. Its private half leaves this browser only as an encrypted copy.
export async function createLockKeyPair(): Promise<LockKeyPair> {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 3072,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt'],
  );

  const publicKey = await crypto.subtle.exportKey('spki', pair.publicKey);
  const privateKey = await crypto.subtle.exportKey('pkcs8', pair.privateKey);

  return {
    publicKey: new Uint8Array(publicKey).toBase64({ alphabet: 'base64url', omitPadding: true }),
    privateKey: new Uint8Array(privateKey),
  };
}
