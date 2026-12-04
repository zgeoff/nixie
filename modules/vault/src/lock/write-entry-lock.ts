import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultLockChangedCodec } from '../record/vault-lock-changed-codec';
import { readSealedValue } from '../seal/read-sealed-value';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeKeyRows } from '../seal/remove-key-rows';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeKeyMark } from '../seal/write-key-mark';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext, VaultTables } from '../types';
import { buildSecretContext } from './build-secret-context';
import { buildWrapperContext } from './build-wrapper-context';
import { deriveWrappingKey } from './derive-wrapping-key';
import { encryptText } from './encrypt-text';
import type { PRFAnswer } from './open-secret-key';
import { probeLiveCredential } from './probe-live-credential';
import { readPRFSalt } from './read-prf-salt';
import { writeKeysDestroyed } from './write-keys-destroyed';

export interface EntryLockRequest {
  readonly account: string;
  readonly prf: PRFAnswer;
  readonly guard: WriteGuard;
}

export type EntryLockResult =
  | { readonly kind: 'locked'; readonly destroyedSequence: number }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'already_locked' }
  | { readonly kind: 'bad_prf' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'refused' };

type CommitResult =
  | Exclude<EntryLockResult, { readonly kind: 'locked' }>
  | { readonly kind: 'done'; readonly oldKeyID: string };

// Locks an entry in the order that keeps an older key-store backup from opening the new secret: seal
// the secret under a new key, wrap that key, name the new sealed secret in one transaction, and only
// then remove the old key and write the record that makes a backup due.
export async function writeEntryLock(
  context: VaultContext,
  request: EntryLockRequest,
): Promise<EntryLockResult> {
  const row = await readEntryByAccount(context.log.writer.db, request.account);

  if (row === undefined) {
    return { kind: 'not_found' };
  }

  if (row.state === 'forgotten') {
    return { kind: 'forgotten' };
  }

  if (row.is_locked === 1) {
    return { kind: 'already_locked' };
  }

  const secret = await readSealedValue(context.log, row.secret_key_id, 'secret');

  if (secret === null) {
    return { kind: 'forgotten' };
  }

  const salt = await readPRFSalt(context, request.account);

  const wrappingKey = await deriveWrappingKey(request.prf.output, salt, row.entry_id).catch(
    () => null,
  );

  if (wrappingKey === null) {
    return { kind: 'bad_prf' };
  }

  const secretKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);

  const exported = await crypto.subtle.exportKey('raw', secretKey);

  const raw = new Uint8Array(exported);

  const wrapped = await encryptText(
    wrappingKey,
    buildWrapperContext(row.entry_id, request.prf.credentialID),
    raw.toBase64({ alphabet: 'base64url' }),
  );

  const sealed = await encryptText(secretKey, buildSecretContext(row.entry_id), secret);
  const secretKeyID = await writeSealedValue(context, 'locked_secret', sealed);

  // a failure of the next write leaves the mark of the first key for the next start to remove
  const wrapperKeyID = await writeSealedValue(context, 'locked_wrapper', wrapped);

  const written = [secretKeyID, wrapperKeyID];
  let outcome: CommitResult;

  try {
    outcome = await commitLock(context, request, {
      secretKeyID,
      wrapperKeyID,
      salt,
      expectedKeyID: row.secret_key_id,
    });
  } catch (error) {
    await removeSealedKeys(context, written).catch(() => null);

    throw error;
  }

  if (outcome.kind !== 'done') {
    await removeSealedKeys(context, written);

    return outcome;
  }

  await removeKeyRows(context, [outcome.oldKeyID]);

  return {
    kind: 'locked',
    destroyedSequence: await writeKeysDestroyed(context, { entryID: row.entry_id, cause: 'lock' }, [
      outcome.oldKeyID,
    ]),
  };
}

interface LockKeys {
  readonly secretKeyID: string;
  readonly wrapperKeyID: string;
  readonly salt: string;

  // the secret key that the lock read the secret from, which a change since then makes stale
  readonly expectedKeyID: string;
}

function commitLock(
  context: VaultContext,
  request: EntryLockRequest,
  keys: LockKeys,
): Promise<CommitResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<CommitResult> => {
    if (!(await request.guard(tx))) {
      return { kind: 'refused' };
    }

    // a passkey revoked since its tap was verified must not get the only wrapper
    if (!(await probeLiveCredential(tx, request.prf.credentialID))) {
      return { kind: 'refused' };
    }

    const entry = await readEntryByAccount(tx, request.account);

    if (entry === undefined) {
      return { kind: 'not_found' };
    }

    if (entry.state === 'forgotten') {
      return { kind: 'forgotten' };
    }

    if (entry.is_locked === 1) {
      return { kind: 'already_locked' };
    }

    if (entry.secret_key_id !== keys.expectedKeyID) {
      return { kind: 'changed' };
    }

    await tx
      .$extendTables<VaultTables>()
      .insertInto('locked_wrappers')
      .values({
        entry_id: entry.entry_id,
        credential_id: request.prf.credentialID,
        key_id: keys.wrapperKeyID,
        salt: keys.salt,
      })
      .execute();

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultLockChangedCodec.kind,
        definitions: context.definitions(),
        payload: vaultLockChangedCodec.encode({
          entryID: entry.entry_id,
          isLocked: true,
          secretKeyID: keys.secretKeyID,
          version: entry.version + 1,
        }),
      },
    ]);

    await removeKeyMarks(tx, [keys.secretKeyID, keys.wrapperKeyID]);
    await writeKeyMark(tx, context, entry.secret_key_id);

    return { kind: 'done', oldKeyID: entry.secret_key_id };
  });
}
