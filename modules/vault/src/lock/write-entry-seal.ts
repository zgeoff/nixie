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
import type { VaultContext } from '../types';
import { buildSecretContext } from './build-secret-context';
import { encryptText } from './encrypt-text';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readVaultLock } from './read-vault-lock';
import { writeKeysDestroyed } from './write-keys-destroyed';

export interface EntrySealRequest {
  readonly account: string;
  readonly guard: WriteGuard;
}

export type EntrySealResult =
  | { readonly kind: 'locked'; readonly destroyedSequence: number }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'already_locked' }

  // the vault has no lock key pair, or no live passkey holds a copy of its private key
  | { readonly kind: 'no_lock_key' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'refused' };

type CommitResult =
  | Exclude<EntrySealResult, { readonly kind: 'locked' }>
  | { readonly kind: 'done'; readonly oldKeyID: string };

// Seals an entry to the lock public key: a new entry key seals the secret, and the lock public key
// seals the entry key, so only a holder of the lock private key opens either. It checks no passkey:
// the guard it is given decides who may seal. The server drops the entry key when this returns.
export async function writeEntrySeal(
  context: VaultContext,
  request: EntrySealRequest,
): Promise<EntrySealResult> {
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

  const lock = await readVaultLock(context.log.writer.db);

  if (lock === null || lock.publicKey === null || lock.lockKey === null) {
    return { kind: 'no_lock_key' };
  }

  const secret = await readSealedValue(context.log, row.secret_key_id, 'secret');

  if (secret === null) {
    return { kind: 'forgotten' };
  }

  const entryKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);

  const sealedSecret = await encryptText(entryKey, buildSecretContext(row.entry_id), secret);
  const sealedEntryKey = await sealEntryKey(entryKey, lock.publicKey);
  const secretKeyID = await writeSealedValue(context, 'locked_secret', sealedSecret);

  // a failure of the next write leaves the mark of the first key for the next start to remove
  const entryKeyID = await writeSealedValue(context, 'entry_key', sealedEntryKey);

  const written = [secretKeyID, entryKeyID];
  let outcome: CommitResult;

  try {
    outcome = await commitSeal(context, request, {
      secretKeyID,
      entryKeyID,
      lockKey: lock.lockKey,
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

// The entry key's raw bytes under RSA-OAEP with SHA-256 and no label, as base64url
async function sealEntryKey(entryKey: CryptoKey, publicKey: string): Promise<string> {
  const sealer = await crypto.subtle.importKey(
    'spki',
    Uint8Array.fromBase64(publicKey, { alphabet: 'base64url' }),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  );

  const raw = await crypto.subtle.exportKey('raw', entryKey);
  const sealed = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, sealer, raw);

  return new Uint8Array(sealed).toBase64({ alphabet: 'base64url', omitPadding: true });
}

interface SealKeys {
  readonly secretKeyID: string;
  readonly entryKeyID: string;

  // the digest of the lock public key that the entry key was sealed to
  readonly lockKey: string;

  // the secret key that the seal read the secret from, which a change since then makes stale
  readonly expectedKeyID: string;
}

function commitSeal(
  context: VaultContext,
  request: EntrySealRequest,
  keys: SealKeys,
): Promise<CommitResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<CommitResult> => {
    if (!(await request.guard(tx))) {
      return { kind: 'refused' };
    }

    // an entry sealed to a key pair with no live copy, or to one since replaced, would never open
    const lock = await readVaultLock(tx);
    const copies = await readLiveLockCopies(tx);

    if (lock === null || lock.lockKey === null || copies.length === 0) {
      return { kind: 'no_lock_key' };
    }

    if (lock.lockKey !== keys.lockKey) {
      return { kind: 'changed' };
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

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultLockChangedCodec.kind,
        definitions: context.definitions(),
        payload: vaultLockChangedCodec.encode({
          entryID: entry.entry_id,
          isLocked: true,
          secretKeyID: keys.secretKeyID,
          version: entry.version + 1,
          entryKeyID: keys.entryKeyID,
        }),
      },
    ]);

    await removeKeyMarks(tx, [keys.secretKeyID, keys.entryKeyID]);
    await writeKeyMark(tx, context, entry.secret_key_id);

    return { kind: 'done', oldKeyID: entry.secret_key_id };
  });
}
