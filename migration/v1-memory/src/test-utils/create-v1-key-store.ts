import type { OpenSealed } from '../types.ts';

// How the source answers a key it no longer holds: missing after a v1 erasure, discarded after
// routine cleanup, lost or absent with nothing v1 recorded behind it.
type GoneKey = 'missing' | 'discarded' | 'lost' | 'absent';

// A stand-in for v1's record key store and the import's opener. It does no cipher work, since only
// the import's own opener may: a sealed value records the key ID and the additional data it was
// sealed with, and opens only with both. A removed key reads as the source would answer it.
export function createV1KeyStore() {
  const removed = new Map<string, GoneKey>();

  const openSealed: OpenSealed = (keyID, sealed, additionalData) => {
    const gone = removed.get(keyID);

    if (gone !== undefined) {
      return Promise.resolve({ kind: gone });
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

    return Promise.resolve({ kind: 'open', bytes: new TextEncoder().encode(plain) });
  };

  return {
    // seals a JSON value under a key ID, as base64, the way v1's sealed codec stored it
    seal: (keyID: string, value: unknown, additionalData: string): string =>
      new TextEncoder()
        .encode(JSON.stringify({ keyID, additionalData, plain: JSON.stringify(value) }))
        .toBase64(),
    remove: (keyID: string, gone: GoneKey = 'missing') => {
      removed.set(keyID, gone);
    },
    openSealed,
  };
}
