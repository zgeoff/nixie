// The key of one lock, 32 bytes, sealed to the public half as nixie seals it.
export async function sealLockKey(
  key: Uint8Array<ArrayBuffer>,
  publicKey: string,
): Promise<string> {
  const sealer = await crypto.subtle.importKey(
    'spki',
    Uint8Array.fromBase64(publicKey, { alphabet: 'base64url' }),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  );

  const sealed = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, sealer, key);

  return new Uint8Array(sealed).toBase64({ alphabet: 'base64url', omitPadding: true });
}
