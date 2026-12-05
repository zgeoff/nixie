// The HMAC of a card number under a server key, as hex. It is the only form of the number that a
// record or a row holds, and it never shows the number without the key.
export async function readCardFingerprint(key: CryptoKey, number: string): Promise<string> {
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`card_number:${number}`),
  );

  return new Uint8Array(signature).toHex();
}
