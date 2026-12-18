// A key as a passkey tap would open it.
export function createLockKey(): Promise<CryptoKey> {
  // oxlint-disable-next-line eslint/no-restricted-properties -- stands in for the key a tap gives
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
