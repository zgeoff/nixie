const modulusBits = 3072;

// Whether the text is an RSA-OAEP public key of 3072 bits in the SubjectPublicKeyInfo form, as
// base64url. The vault seals each entry key to this key, so one that fails to import would leave
// every later lock with nothing to seal to.
export async function probeLockPublicKey(publicKey: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      'spki',
      Uint8Array.fromBase64(publicKey, { alphabet: 'base64url' }),
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      true,
      ['encrypt'],
    );

    return 'modulusLength' in key.algorithm && key.algorithm.modulusLength === modulusBits;
  } catch {
    return false;
  }
}
