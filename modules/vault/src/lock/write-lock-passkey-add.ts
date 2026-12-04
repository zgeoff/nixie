import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext, VaultTables } from '../types';
import { buildWrapperContext } from './build-wrapper-context';
import { deriveWrappingKey } from './derive-wrapping-key';
import { encryptText } from './encrypt-text';
import type { PRFAnswer } from './open-secret-key';
import { openSecretKey } from './open-secret-key';
import { probeLiveCredential } from './probe-live-credential';
import { readWrappers } from './read-wrappers';

export interface LockPasskeyAddRequest {
  readonly account: string;

  // a passkey that holds a copy, and the passkey to add; each credential is the one that answered
  readonly holder: PRFAnswer;
  readonly added: PRFAnswer;
  readonly guard: WriteGuard;
}

export type LockPasskeyAddResult =
  | { readonly kind: 'added' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'not_locked' }
  | { readonly kind: 'no_copy' }
  | { readonly kind: 'already_copy' }
  | { readonly kind: 'bad_prf' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'refused' };

type CommitResult =
  | Exclude<LockPasskeyAddResult, { readonly kind: 'added' }>
  | { readonly kind: 'done' };

// Gives a second passkey a copy of a locked entry's secret key: the holder's PRF output unwraps it,
// and the new passkey's own PRF output wraps it again, under the salt every copy of the entry holds.
export async function writeLockPasskeyAdd(
  context: VaultContext,
  request: LockPasskeyAddRequest,
): Promise<LockPasskeyAddResult> {
  const row = await readEntryByAccount(context.log.writer.db, request.account);

  if (row === undefined) {
    return { kind: 'not_found' };
  }

  if (row.state === 'forgotten') {
    return { kind: 'forgotten' };
  }

  if (row.is_locked === 0) {
    return { kind: 'not_locked' };
  }

  const opening = await openSecretKey(context, row.entry_id, request.holder);

  if (opening.kind !== 'opened') {
    return opening;
  }

  const wrappers = await readWrappers(context.log.writer.db, row.entry_id);

  const salt = wrappers.find(
    (wrapper) => wrapper.credential_id === request.holder.credentialID,
  )?.salt;

  if (wrappers.some((wrapper) => wrapper.credential_id === request.added.credentialID)) {
    return { kind: 'already_copy' };
  }

  if (salt === undefined) {
    return { kind: 'bad_prf' };
  }

  const wrappingKey = await deriveWrappingKey(request.added.output, salt, row.entry_id).catch(
    () => null,
  );

  if (wrappingKey === null) {
    return { kind: 'bad_prf' };
  }

  const exported = await crypto.subtle.exportKey('raw', opening.key);

  const raw = new Uint8Array(exported);

  const wrapped = await encryptText(
    wrappingKey,
    buildWrapperContext(row.entry_id, request.added.credentialID),
    raw.toBase64({ alphabet: 'base64url' }),
  );

  const keyID = await writeSealedValue(context, 'locked_wrapper', wrapped);

  let outcome: CommitResult;

  try {
    outcome = await commitAdd(context, request, { keyID, salt, expectedKeyID: row.secret_key_id });
  } catch (error) {
    await removeSealedKeys(context, [keyID]).catch(() => null);

    throw error;
  }

  if (outcome.kind !== 'done') {
    await removeSealedKeys(context, [keyID]);

    return outcome;
  }

  return { kind: 'added' };
}

interface AddKeys {
  readonly keyID: string;
  readonly salt: string;
  readonly expectedKeyID: string;
}

function commitAdd(
  context: VaultContext,
  request: LockPasskeyAddRequest,
  keys: AddKeys,
): Promise<CommitResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<CommitResult> => {
    if (!(await request.guard(tx))) {
      return { kind: 'refused' };
    }

    // a passkey revoked since its tap was verified must not get a wrapper
    if (!(await probeLiveCredential(tx, request.added.credentialID))) {
      return { kind: 'refused' };
    }

    const entry = await readEntryByAccount(tx, request.account);

    if (entry === undefined) {
      return { kind: 'not_found' };
    }

    if (entry.state === 'forgotten') {
      return { kind: 'forgotten' };
    }

    // the key that the copy holds is the one that the sealed secret is under, until a lock or an
    // unlock changes it
    if (entry.is_locked === 0 || entry.secret_key_id !== keys.expectedKeyID) {
      return { kind: 'changed' };
    }

    const wrappers = await readWrappers(tx, entry.entry_id);

    if (!wrappers.some((wrapper) => wrapper.credential_id === request.holder.credentialID)) {
      return { kind: 'changed' };
    }

    if (wrappers.some((wrapper) => wrapper.credential_id === request.added.credentialID)) {
      return { kind: 'already_copy' };
    }

    await tx
      .$extendTables<VaultTables>()
      .insertInto('locked_wrappers')
      .values({
        entry_id: entry.entry_id,
        credential_id: request.added.credentialID,
        key_id: keys.keyID,
        salt: keys.salt,
      })
      .execute();

    await removeKeyMarks(tx, [keys.keyID]);

    return { kind: 'done' };
  });
}
