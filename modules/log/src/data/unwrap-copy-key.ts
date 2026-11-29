export function unwrapCopyKey(
  deploymentKey: CryptoKey,
  wrapped: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  return crypto.subtle.unwrapKey(
    'raw',
    wrapped,
    deploymentKey,
    'AES-KW',
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );
}
