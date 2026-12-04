import { readSealedValue } from '../seal/read-sealed-value';
import type { VaultContext, VaultRowReader } from '../types';
import { buildWrapperContext } from './build-wrapper-context';
import { decryptText } from './decrypt-text';
import { deriveWrappingKey } from './derive-wrapping-key';
import { readWrappers } from './read-wrappers';

export interface PRFAnswer {
  // the credential of the assertion that the server verified
  readonly credentialID: string;
  readonly output: string;
}

export type SecretKeyOpening =
  | { readonly kind: 'opened'; readonly key: CryptoKey }
  | { readonly kind: 'no_copy' }
  | { readonly kind: 'bad_prf' };

// Unwraps an entry's secret key with the PRF output of a passkey that holds a copy. The key lives in
// the caller's memory, and nothing writes it or the output anywhere. A caller inside a write
// transaction passes it as the reader, because a read on the writer's handle waits for it.
export async function openSecretKey(
  context: VaultContext,
  entryID: string,
  answer: PRFAnswer,
  reader: VaultRowReader = context.log.writer.db,
): Promise<SecretKeyOpening> {
  const wrappers = await readWrappers(reader, entryID);

  const wrapper = wrappers.find((candidate) => candidate.credential_id === answer.credentialID);

  if (wrapper === undefined) {
    return { kind: 'no_copy' };
  }

  const wrapped = await readSealedValue(context.log, wrapper.key_id, 'locked_wrapper');

  if (wrapped === null) {
    return { kind: 'bad_prf' };
  }

  const wrappingKey = await deriveWrappingKey(answer.output, wrapper.salt, entryID).catch(
    () => null,
  );

  if (wrappingKey === null) {
    return { kind: 'bad_prf' };
  }

  const raw = await decryptText(
    wrappingKey,
    buildWrapperContext(entryID, answer.credentialID),
    wrapped,
  );

  if (raw === null) {
    return { kind: 'bad_prf' };
  }

  const key = await crypto.subtle.importKey(
    'raw',
    Uint8Array.fromBase64(raw, { alphabet: 'base64url' }),
    'AES-GCM',
    true,
    ['encrypt', 'decrypt'],
  );

  return { kind: 'opened', key };
}
