import type { WriteTransaction } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultLockChangedCodec } from '../record/vault-lock-changed-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { writeKeyMark } from '../seal/write-key-mark';
import { writeKeyRow } from '../seal/write-key-row';
import { readEntryByID } from '../store/read-entry-by-id';
import type { VaultContext, VaultTables } from '../types';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readVaultLock } from './read-vault-lock';
import { readWrappers } from './read-wrappers';
import { sealEntryKey } from './seal-entry-key';

export interface LegacyMoveRequest {
  readonly entryID: string;

  // the credential of the verified tap whose PRF output opened the entry's key
  readonly credentialID: string;

  // the entry's secret key, as that passkey's own wrapper held it
  readonly key: CryptoKey;

  // a key store ID that a committed mark names, for the sealed entry key
  readonly entryKeyID: string;
}

// Moves an entry whose key is wrapped for each of its own passkeys onto the lock key pair, in the
// transaction of the call that opened the key. It returns the wrappers' key store IDs, which the
// caller destroys once the transaction has committed, or null for an entry that stays as it was.
export async function writeLegacyMove(
  tx: WriteTransaction,
  context: VaultContext,
  request: LegacyMoveRequest,
): Promise<readonly string[] | null> {
  const state = await readMoveState(tx, request);

  if (state === null) {
    return null;
  }

  await writeKeyRow(context, {
    keyID: request.entryKeyID,
    column: 'entry_key',
    value: await sealEntryKey(request.key, state.publicKey),
  });

  await tx
    .$extendTables<VaultTables>()
    .deleteFrom('locked_wrappers')
    .where('entry_id', '=', request.entryID)
    .execute();

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: vaultLockChangedCodec.kind,
      definitions: context.definitions(),
      payload: vaultLockChangedCodec.encode({
        entryID: request.entryID,
        isLocked: true,
        secretKeyID: state.secretKeyID,
        version: state.version,
        entryKeyID: request.entryKeyID,
      }),
    },
  ]);

  await removeKeyMarks(tx, [request.entryKeyID]);

  for (const keyID of state.wrapperKeyIDs) {
    await writeKeyMark(tx, context, keyID);
  }

  return state.wrapperKeyIDs;
}

interface MoveState {
  readonly secretKeyID: string;
  readonly version: number;
  readonly publicKey: string;
  readonly wrapperKeyIDs: readonly string[];
}

// What a move starts from, or null when the entry does not move. The passkey that opened the key
// must hold a live lock copy, because an entry sealed to a lock key pair that the passkey holds no
// copy of would open with nothing.
async function readMoveState(
  tx: WriteTransaction,
  request: LegacyMoveRequest,
): Promise<MoveState | null> {
  const entry = await readEntryByID(tx, request.entryID);

  const isLegacy =
    entry !== undefined &&
    entry.state !== 'forgotten' &&
    entry.is_locked === 1 &&
    entry.entry_key_id === null;

  if (!isLegacy) {
    return null;
  }

  const lock = await readVaultLock(tx);

  if (lock === null || lock.publicKey === null) {
    return null;
  }

  const copies = await readLiveLockCopies(tx);
  const wrappers = await readWrappers(tx, entry.entry_id);

  const hasWrapper = wrappers.some((wrapper) => wrapper.credential_id === request.credentialID);
  const hasCopy = copies.some((copy) => copy.credential_id === request.credentialID);

  if (!hasWrapper || !hasCopy) {
    return null;
  }

  return {
    secretKeyID: entry.secret_key_id,
    version: entry.version,
    publicKey: lock.publicKey,
    wrapperKeyIDs: wrappers.map((wrapper) => wrapper.key_id),
  };
}
