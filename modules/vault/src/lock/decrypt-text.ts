const ivBytes = 12;

// Opens the text that encryptText sealed, or null for the wrong key, the wrong context or damaged bytes
export async function decryptText(
  key: CryptoKey,
  context: string,
  sealed: string,
): Promise<string | null> {
  try {
    const bytes = Uint8Array.fromBase64(sealed, { alphabet: 'base64url' });

    const opened = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes.subarray(0, ivBytes),
        additionalData: new TextEncoder().encode(context),
      },
      key,
      bytes.subarray(ivBytes),
    );

    return new TextDecoder().decode(opened);
  } catch {
    return null;
  }
}
