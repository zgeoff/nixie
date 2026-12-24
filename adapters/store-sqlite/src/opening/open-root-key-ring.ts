import { readFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { KeyRing } from '@heynixie/events';

export type OpenedKeyRing =
  | {
      readonly kind: 'opened';
      readonly keyRing: KeyRing;

      // The root key in each way that a text writes bytes, for the vault to scrub.
      readonly rootKeyTexts: readonly string[];
    }
  | {
      readonly kind: 'refused';
      readonly reason: 'missing-root' | 'bad-root';
      readonly detail: string;
    };

const rootKeyBytes = 32;

// Reads the root key from a file outside the database.
export function openRootKeyRing(rootKeyPath: string): OpenedKeyRing {
  let bytes: Uint8Array;

  try {
    bytes = readFileSync(rootKeyPath);
  } catch {
    return {
      kind: 'refused',
      reason: 'missing-root',
      detail: `put the ${rootKeyBytes}-byte root key at ${rootKeyPath}`,
    };
  }

  if (bytes.byteLength !== rootKeyBytes) {
    return {
      kind: 'refused',
      reason: 'bad-root',
      detail: `the root key at ${rootKeyPath} holds ${bytes.byteLength} bytes; it must hold exactly ${rootKeyBytes}`,
    };
  }

  const key = Buffer.from(bytes);
  const hex = key.toString('hex');
  const base64 = key.toString('base64');

  return {
    kind: 'opened',
    keyRing: openLocalKeyRing(bytes),
    rootKeyTexts: [
      hex,
      hex.toUpperCase(),
      base64,
      base64.replaceAll('=', ''),
      key.toString('base64url'),
    ],
  };
}
