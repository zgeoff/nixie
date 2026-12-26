import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { KeyRing } from '../types.ts';
import { sealBytes, unsealBytes } from './seal-bytes.ts';

const ROOT_KEY_BYTES = 32;

const CHECK_VALUE = new TextEncoder().encode('events key ring check');

// A key ring whose 32-byte root key the host holds in its own process, such as one read from a key
// file outside the database.
export function openLocalKeyRing(rootKey: Uint8Array): KeyRing {
  if (rootKey.byteLength !== ROOT_KEY_BYTES) {
    throw new Error(`the root key must be ${ROOT_KEY_BYTES} bytes, got ${rootKey.byteLength}`);
  }

  const root = new Uint8Array(rootKey);

  return {
    check: {
      seal: () => sealBytes(root, CHECK_VALUE, ['check']),
      matches: (sealed) => isCheckValue(root, sealed),
    },
    wrap: (keyID, key) => sealBytes(root, key, ['key', keyID]),
    unwrap: (keyID, wrapped) => unsealBytes(root, wrapped, ['key', keyID]),
    fingerprint: (purpose, value) => buildFingerprint(root, purpose, value),
  };
}

function isCheckValue(root: Uint8Array, sealed: Uint8Array): boolean {
  try {
    const opened = unsealBytes(root, sealed, ['check']);

    return opened.byteLength === CHECK_VALUE.byteLength && timingSafeEqual(opened, CHECK_VALUE);
  } catch {
    return false;
  }
}

const FINGERPRINT_KEY_BYTES = 32;

// HMAC-SHA-256 under a key derived from the root key for the purpose, so the same value gives
// unrelated fingerprints for two purposes, and nobody without the root key can test a guess.
function buildFingerprint(root: Uint8Array, purpose: string, value: Uint8Array): Uint8Array {
  if (purpose === '') {
    throw new Error('a fingerprint needs a purpose');
  }

  const info = new TextEncoder().encode(`events fingerprint:${purpose}`);

  const purposeKey = new Uint8Array(
    hkdfSync('sha256', root, new Uint8Array(), info, FINGERPRINT_KEY_BYTES),
  );

  return new Uint8Array(createHmac('sha256', purposeKey).update(value).digest());
}
