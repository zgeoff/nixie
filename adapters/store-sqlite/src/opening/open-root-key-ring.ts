import { readFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { KeyRing } from '@heynixie/events';

export type OpenedKeyRing =
  | {
      readonly kind: 'opened';
      readonly keyRing: KeyRing;

      // The root key in each way that a text writes bytes, and as itself when its bytes are text, for
      // the vault to scrub.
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
  const text = parseKeyText(bytes);

  return {
    kind: 'opened',
    keyRing: openLocalKeyRing(bytes),
    rootKeyTexts: [
      hex,
      hex.toUpperCase(),
      base64,
      base64.replaceAll('=', ''),
      key.toString('base64url'),
      ...(text === null ? [] : [text]),
    ],
  };
}

// A shorter text is mostly padding, and may be a word that other text holds too.
const SHORTEST_KEY_TEXT_BYTES = 24;

// The key as the text that someone typed or a password generator made, without the spaces or the
// newline around it. Null for a key of binary bytes, and for a text too short to look for.
function parseKeyText(bytes: Uint8Array): string | null {
  let text: string;

  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
  } catch {
    return null;
  }

  const hasControl = /[^\P{Cc}\s]/u.test(text);

  return hasControl || Buffer.byteLength(text) < SHORTEST_KEY_TEXT_BYTES ? null : text;
}
