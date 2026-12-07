// The entry key's raw bytes under RSA-OAEP with SHA-256 and no label, as base64url. Only the lock
// private key opens the result, so the server can store it and send it before a tap.
export async function sealEntryKey(entryKey: CryptoKey, publicKey: string): Promise<string> {
  const sealer = await crypto.subtle.importKey(
    'spki',
    Uint8Array.fromBase64(publicKey, { alphabet: 'base64url' }),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  );

  const raw = await crypto.subtle.exportKey('raw', entryKey);
  const sealed = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, sealer, raw);

  return new Uint8Array(sealed).toBase64({ alphabet: 'base64url', omitPadding: true });
}
