import type { OpenSealed } from '../types.ts';

// A stand-in for v1's record key store and the import's opener. It does no cipher work, since only
// the import's own opener may: a sealed value records the key ID and the additional data it was
// sealed with, and opens only with both. A key the store lacks reads missing.
export function createV1KeyStore() {
  const removed = new Set<string>();

  const openSealed: OpenSealed = (keyID, sealed, additionalData) => {
    if (removed.has(keyID)) {
      return Promise.resolve({ kind: 'missing' });
    }

    const parsed: unknown = JSON.parse(new TextDecoder().decode(sealed));

    const isMatch =
      typeof parsed === 'object' &&
      parsed !== null &&
      'keyID' in parsed &&
      'additionalData' in parsed &&
      'plain' in parsed &&
      parsed.keyID === keyID &&
      parsed.additionalData === additionalData &&
      typeof parsed.plain === 'string';

    if (!isMatch) {
      return Promise.resolve({ kind: 'unreadable' });
    }

    const plain = String(Reflect.get(parsed, 'plain'));

    return Promise.resolve({ kind: 'open', value: new TextEncoder().encode(plain) });
  };

  return {
    // seals a JSON value under a key ID, as base64, the way v1's sealed codec stored it
    seal: (keyID: string, value: unknown, additionalData: string): string =>
      new TextEncoder()
        .encode(JSON.stringify({ keyID, additionalData, plain: JSON.stringify(value) }))
        .toBase64(),
    remove: (keyID: string) => {
      removed.add(keyID);
    },
    openSealed,
  };
}
