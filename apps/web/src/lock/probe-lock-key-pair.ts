// Whether the private key opens a value sealed to the lock public key. The web client checks each
// copy with it before the server stores the copy, because nothing repairs a copy that fails to open.
export async function probeLockKeyPair(
  privateKey: Uint8Array<ArrayBuffer>,
  publicKey: string,
): Promise<boolean> {
  try {
    const algorithm = { name: 'RSA-OAEP', hash: 'SHA-256' };

    const sealer = await crypto.subtle.importKey(
      'spki',
      Uint8Array.fromBase64(publicKey, { alphabet: 'base64url' }),
      algorithm,
      false,
      ['encrypt'],
    );

    const opener = await crypto.subtle.importKey('pkcs8', privateKey, algorithm, false, [
      'decrypt',
    ]);

    const value = crypto.getRandomValues(new Uint8Array(32));

    const sealed = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, sealer, value);
    const opened = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, opener, sealed);

    return new Uint8Array(opened).toBase64() === value.toBase64();
  } catch {
    return false;
  }
}
