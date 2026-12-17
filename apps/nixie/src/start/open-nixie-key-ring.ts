import { readFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { KeyRing } from '@heynixie/kernel';

export type OpenedKeyRing =
  | { readonly kind: 'opened'; readonly keyRing: KeyRing }
  | {
      readonly kind: 'refused';
      readonly reason: 'missing-root' | 'bad-root';
      readonly detail: string;
    };

const rootKeyBytes = 32;

// Reads the root key from a file outside the database. The importer opens its target the same way.
export function openNixieKeyRing(rootKeyPath: string): OpenedKeyRing {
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

  return { kind: 'opened', keyRing: openLocalKeyRing(bytes) };
}
