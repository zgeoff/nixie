import { LOCKED_PREFIX } from './constants.ts';

// Seals a value under a key that only a passkey tap gives back. nixie stores the result and can't
// open it alone.
export async function lockValue(value: string, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));

  // oxlint-disable-next-line eslint/no-restricted-properties -- the event log can't seal under a key it must not hold
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Buffer.from(value));

  return `${LOCKED_PREFIX}${Buffer.concat([iv, Buffer.from(sealed)]).toString('base64')}`;
}
