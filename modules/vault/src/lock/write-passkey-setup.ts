import type { RecordInput, WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultLockCopyAddedCodec } from '../record/vault-lock-copy-added-codec';
import { vaultLockCopyReplacedCodec } from '../record/vault-lock-copy-replaced-codec';
import { vaultLockKeySetCodec } from '../record/vault-lock-key-set-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeKeyRows } from '../seal/remove-key-rows';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeKeyMark } from '../seal/write-key-mark';
import { writeSealedValue } from '../seal/write-sealed-value';
import type { VaultContext, VaultRowReader } from '../types';
import type { SetupRefusal } from './pick-setup-refusal';
import { pickSetupRefusal } from './pick-setup-refusal';
import { probeLiveCredential } from './probe-live-credential';
import { probeLockPublicKey } from './probe-lock-public-key';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readVaultLock } from './read-vault-lock';
import { writeKeysDestroyed } from './write-keys-destroyed';

export interface PasskeySetupRequest {
  // the credential whose assertion answered the setup's challenge
  readonly credentialID: string;

  // the lock private key as the web client wrapped it for that passkey
  readonly copy: string;

  // the public key and the recovery copy of the setup that makes the lock key pair
  readonly first?: { readonly publicKey: string; readonly recoveryCopy: string };

  // the digest of the lock public key that the setup's challenge returned, or null for none
  readonly boundLockKey: string | null;
  readonly guard: WriteGuard;
}

export type PasskeySetupResult =
  | { readonly kind: 'set_up' }
  | { readonly kind: SetupRefusal }
  | { readonly kind: 'bad_public_key' }
  | { readonly kind: 'refused' };

type CommitResult =
  | Exclude<PasskeySetupResult, { readonly kind: 'set_up' }>
  | { readonly kind: 'done'; readonly oldKeyID: string | null };

// The wrapped values go to the key store first, and one transaction then checks the vault's state
// again and names them, so a refusal or a stop leaves only marked keys, which the refusal or the
// next start removes. A replaced copy's key goes once the new one is named.
export async function writePasskeySetup(
  context: VaultContext,
  request: PasskeySetupRequest,
): Promise<PasskeySetupResult> {
  if (request.first !== undefined && !(await probeLockPublicKey(request.first.publicKey))) {
    return { kind: 'bad_public_key' };
  }

  const early = await readSetupRefusal(context.log.writer.db, request);

  if (early !== null) {
    return { kind: early };
  }

  const copyKeyID = await writeSealedValue(context, 'lock_copy', request.copy);

  // a failure of the next write leaves the mark of the first key for the next start to remove
  const recoveryKeyID =
    request.first === undefined
      ? null
      : await writeSealedValue(context, 'recovery_copy', request.first.recoveryCopy);

  const written = recoveryKeyID === null ? [copyKeyID] : [copyKeyID, recoveryKeyID];
  let outcome: CommitResult;

  try {
    outcome = await commitSetup(context, request, { copyKeyID, recoveryKeyID });
  } catch (error) {
    await removeSealedKeys(context, written).catch(() => null);

    throw error;
  }

  if (outcome.kind !== 'done') {
    await removeSealedKeys(context, written);

    return outcome;
  }

  if (outcome.oldKeyID !== null) {
    await removeKeyRows(context, [outcome.oldKeyID]);

    await writeKeysDestroyed(context, { entryID: null, cause: 'copy_replaced' }, [
      outcome.oldKeyID,
    ]);
  }

  return { kind: 'set_up' };
}

async function readSetupRefusal(
  reader: VaultRowReader,
  request: PasskeySetupRequest,
): Promise<SetupRefusal | null> {
  const lock = await readVaultLock(reader);
  const copies = await readLiveLockCopies(reader);

  return pickSetupRefusal({
    currentLockKey: lock?.lockKey ?? null,
    boundLockKey: request.boundLockKey,
    hasPublicKey: request.first !== undefined,
    holdsCopy: copies.some((copy) => copy.credential_id === request.credentialID),
    otherCopyCount: copies.filter((copy) => copy.credential_id !== request.credentialID).length,
  });
}

interface SetupKeys {
  readonly copyKeyID: string;
  readonly recoveryKeyID: string | null;
}

function commitSetup(
  context: VaultContext,
  request: PasskeySetupRequest,
  keys: SetupKeys,
): Promise<CommitResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<CommitResult> => {
    if (!(await request.guard(tx))) {
      return { kind: 'refused' };
    }

    // a passkey revoked since its tap was verified must not get a copy
    if (!(await probeLiveCredential(tx, request.credentialID))) {
      return { kind: 'refused' };
    }

    const refusal = await readSetupRefusal(tx, request);

    if (refusal !== null) {
      return { kind: refusal };
    }

    const copies = await readLiveLockCopies(tx);

    const old = copies.find((copy) => copy.credential_id === request.credentialID);
    const copyCodec = old === undefined ? vaultLockCopyAddedCodec : vaultLockCopyReplacedCodec;
    const definitions = context.definitions();
    const records: RecordInput[] = [];

    if (request.first !== undefined && keys.recoveryKeyID !== null) {
      records.push({
        kind: vaultLockKeySetCodec.kind,
        definitions,
        payload: vaultLockKeySetCodec.encode({
          publicKey: request.first.publicKey,
          recoveryKeyID: keys.recoveryKeyID,
        }),
      });
    }

    records.push({
      kind: copyCodec.kind,
      definitions,
      payload: copyCodec.encode({ credentialID: request.credentialID, keyID: keys.copyKeyID }),
    });

    await writeRecordsInTransaction(tx, context.log, records);

    const namedKeyIDs =
      keys.recoveryKeyID === null ? [keys.copyKeyID] : [keys.copyKeyID, keys.recoveryKeyID];

    await removeKeyMarks(tx, namedKeyIDs);

    if (old !== undefined) {
      await writeKeyMark(tx, context, old.key_id);
    }

    return { kind: 'done', oldKeyID: old?.key_id ?? null };
  });
}
