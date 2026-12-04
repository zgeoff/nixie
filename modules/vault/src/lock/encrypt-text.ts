const ivBytes = 12;

// Seals text under an AES-GCM key and binds it to `context`, so bytes copied to another entry or
// another passkey fail to open. The result is base64url of the IV and the ciphertext.
export async function encryptText(key: CryptoKey, context: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(ivBytes));

  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context) },
    key,
    new TextEncoder().encode(text),
  );

  const bytes = new Uint8Array(ivBytes + sealed.byteLength);

  bytes.set(iv);
  bytes.set(new Uint8Array(sealed), ivBytes);

  return bytes.toBase64({ alphabet: 'base64url' });
}
