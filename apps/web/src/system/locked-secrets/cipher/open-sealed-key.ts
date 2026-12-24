import type { KeyBytes } from '../types.ts';

// Opens the key of one lock, which nixie sealed to the public half under RSA-OAEP with SHA-256 and no
// label, and returns its 32 bytes as base64url. null when the private half doesn't open it.
export async function openSealedKey(sealed: string, privateKey: KeyBytes): Promise<string | null> {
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
