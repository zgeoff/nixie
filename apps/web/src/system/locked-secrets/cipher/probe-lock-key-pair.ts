// Whether the private half opens what is sealed to the public half. A copy that failed to open could
// never be repaired, so each one is tried before nixie stores it.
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
