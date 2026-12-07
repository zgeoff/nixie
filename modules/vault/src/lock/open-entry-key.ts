import type { VaultContext, VaultRowReader } from '../types';
import { openSecretKey } from './open-secret-key';
import { pickKeyFit } from './pick-key-fit';
import { readLockedSecret } from './read-locked-secret';

// What a call brings to open a locked entry, beside the assertion that the server verified. The
// caller sends it on only after that assertion and its binding passed.
export interface KeyAnswer {
  // the credential of the verified assertion
  readonly credentialID: string;

  // the PRF output of the tap with the credential that the client says returned it
  readonly prf?: { readonly credentialID: string; readonly output: string };

  // the entry key's 32 raw bytes as base64url, which the web client opened with the tap
  readonly entryKey?: string;
}

interface LockedEntryRef {
  readonly entry_id: string;
  readonly secret_key_id: string;
  readonly entry_key_id: string | null;
}

export type EntryKeyOpening =
  | {
      readonly kind: 'opened';
      readonly key: CryptoKey;

      // the entry's secret when the key had to open it to count, and null for an unwrapped key
      readonly secret: string | null;
    }
  | { readonly kind: 'no_prf' }
  | { readonly kind: 'prf_mismatch' }
  | { readonly kind: 'no_copy' }
  | { readonly kind: 'bad_prf' }
  | { readonly kind: 'key_mismatch' };

// Opens a locked entry's key with the field that fits the entry. An entry key counts only once it
// has opened the entry's sealed secret, so no caller seals or holds anything under another key.
// Nothing writes the key anywhere. A caller inside a write transaction passes it as the reader.
export async function openEntryKey(
  context: VaultContext,
  entry: LockedEntryRef,
  answer: KeyAnswer | undefined,
  reader: VaultRowReader = context.log.writer.db,
): Promise<EntryKeyOpening> {
  const fit = pickKeyFit({
    isSealed: entry.entry_key_id !== null,
    hasPRF: answer?.prf !== undefined,
    hasEntryKey: answer?.entryKey !== undefined,
  });

  if (fit === 'no_prf' || fit === 'key_mismatch') {
    return { kind: fit };
  }

  if (fit === 'prf') {
    if (answer?.prf === undefined || answer.prf.credentialID !== answer.credentialID) {
      return { kind: 'prf_mismatch' };
    }

    const unwrapped = await openSecretKey(
      context,
      entry.entry_id,
      { credentialID: answer.credentialID, output: answer.prf.output },
      reader,
    );

    return unwrapped.kind === 'opened' ? { ...unwrapped, secret: null } : unwrapped;
  }

  const key = await importEntryKey(answer?.entryKey);

  if (key === null) {
    return { kind: 'key_mismatch' };
  }

  const opened = await readLockedSecret(
    context,
    { entryID: entry.entry_id, secretKeyID: entry.secret_key_id },
    () => key,
  );

  return opened === null
    ? { kind: 'key_mismatch' }
    : { kind: 'opened', key, secret: opened.secret };
}

const entryKeyBytes = 32;

// The key of text that is exactly the base64url of 32 bytes with no padding, and null for any other
// text. The decoder also takes white space, padding and spare bits in the last character, so the
// text must equal what its own bytes encode to.
async function importEntryKey(entryKey: string | undefined): Promise<CryptoKey | null> {
  if (entryKey === undefined) {
    return null;
  }

  try {
    const raw = Uint8Array.fromBase64(entryKey, { alphabet: 'base64url' });
    const canonical = raw.toBase64({ alphabet: 'base64url', omitPadding: true });

    if (raw.length !== entryKeyBytes || canonical !== entryKey) {
      return null;
    }

    return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } catch {
    return null;
  }
}
