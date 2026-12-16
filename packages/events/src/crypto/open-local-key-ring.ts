import { timingSafeEqual } from 'node:crypto';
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
