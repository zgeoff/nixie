import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { vaultRecoveryCopyReplacedCodec } from '../record/vault-recovery-copy-replaced-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeKeyRows } from '../seal/remove-key-rows';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeKeyMark } from '../seal/write-key-mark';
import { writeSealedValue } from '../seal/write-sealed-value';
import type { VaultContext, VaultRowReader } from '../types';
import type { RecoveryRefusal } from './pick-recovery-refusal';
import { pickRecoveryRefusal } from './pick-recovery-refusal';
import { probeLiveCredential } from './probe-live-credential';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readVaultLock } from './read-vault-lock';
import { writeKeysDestroyed } from './write-keys-destroyed';

export interface RecoveryCopyRequest {
  // the credential whose assertion answered the challenge
  readonly credentialID: string;

  // the lock private key as the web client wrapped it under the new recovery code
  readonly recoveryCopy: string;

  // the lock key pair that the challenge returned: the digest of its public key and the key store ID
  // of its recovery copy, or null for none
  readonly boundLockKey: string | null;
  readonly boundRecoveryKeyID: string | null;
  readonly guard: WriteGuard;
}

export type RecoveryCopyResult =
  | { readonly kind: 'replaced' }
  | { readonly kind: RecoveryRefusal }
  | { readonly kind: 'refused' };

type CommitResult =
  | Exclude<RecoveryCopyResult, { readonly kind: 'replaced' }>
  | { readonly kind: 'done'; readonly oldKeyID: string };

// Replaces the recovery copy. The new copy goes to the key store first, one transaction then checks
// the vault's state again and names it, and the old copy's key goes afterwards, with the record that
// makes a backup due.
export async function writeRecoveryCopy(
  context: VaultContext,
  request: RecoveryCopyRequest,
): Promise<RecoveryCopyResult> {
  const early = await readRecoveryRefusal(context.log.writer.db, request);

  if (early !== null) {
    return { kind: early };
  }

  const recoveryKeyID = await writeSealedValue(context, 'recovery_copy', request.recoveryCopy);

  let outcome: CommitResult;

  try {
    outcome = await commitRecoveryCopy(context, request, recoveryKeyID);
  } catch (error) {
    await removeSealedKeys(context, [recoveryKeyID]).catch(() => null);

    throw error;
  }

  if (outcome.kind !== 'done') {
    await removeSealedKeys(context, [recoveryKeyID]);

    return outcome;
  }

  await removeKeyRows(context, [outcome.oldKeyID]);

  await writeKeysDestroyed(context, { entryID: null, cause: 'recovery_replaced' }, [
    outcome.oldKeyID,
  ]);

  return { kind: 'replaced' };
}

async function readRecoveryRefusal(
  reader: VaultRowReader,
  request: RecoveryCopyRequest,
): Promise<RecoveryRefusal | null> {
  const lock = await readVaultLock(reader);
  const copies = await readLiveLockCopies(reader);

  return pickRecoveryRefusal({
    currentLockKey: lock?.lockKey ?? null,
    currentRecoveryKeyID: lock?.recoveryKeyID ?? null,
    boundLockKey: request.boundLockKey,
    boundRecoveryKeyID: request.boundRecoveryKeyID,
    holdsCopy: copies.some((copy) => copy.credential_id === request.credentialID),
  });
}

function commitRecoveryCopy(
  context: VaultContext,
  request: RecoveryCopyRequest,
  recoveryKeyID: string,
): Promise<CommitResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<CommitResult> => {
    if (!(await request.guard(tx))) {
      return { kind: 'refused' };
    }

    // a passkey revoked since its tap was verified holds no copy any more
    if (!(await probeLiveCredential(tx, request.credentialID))) {
      return { kind: 'refused' };
    }

    const refusal = await readRecoveryRefusal(tx, request);

    if (refusal !== null) {
      return { kind: refusal };
    }

    const lock = await readVaultLock(tx);

    const oldKeyID = lock?.recoveryKeyID ?? null;

    invariant(oldKeyID !== null, 'a vault with a lock key pair names a recovery copy');

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultRecoveryCopyReplacedCodec.kind,
        definitions: context.definitions(),
        payload: vaultRecoveryCopyReplacedCodec.encode({ recoveryKeyID }),
      },
    ]);

    await removeKeyMarks(tx, [recoveryKeyID]);
    await writeKeyMark(tx, context, oldKeyID);

    return { kind: 'done', oldKeyID };
  });
}
