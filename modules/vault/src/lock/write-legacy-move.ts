import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultLockChangedCodec } from '../record/vault-lock-changed-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeKeyRows } from '../seal/remove-key-rows';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeKeyMark } from '../seal/write-key-mark';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readEntryByID } from '../store/read-entry-by-id';
import type { VaultContext, VaultRowReader, VaultTables } from '../types';
import { readVaultLock } from './read-vault-lock';
import { readWrappedLockCopies } from './read-wrapped-lock-copies';
import { readWrappers } from './read-wrappers';
import { sealEntryKey } from './seal-entry-key';
import { writeKeysDestroyed } from './write-keys-destroyed';

export interface LegacyMoveRequest {
  readonly entryID: string;

  // the credential of the verified tap whose PRF output opened the entry's key
  readonly credentialID: string;

  // the entry's secret key, as that passkey's own wrapper held it
  readonly key: CryptoKey;
}

// `kept` leaves the entry as it was, with every wrapper it had
export type LegacyMoveResult = 'moved' | 'kept';

// Moves an entry whose key is wrapped for each of its own passkeys onto the lock key pair: the lock
// public key seals the same key, and the wrappers go. It moves only while the passkey that opened
// the key holds a live lock copy, so that passkey still opens the entry afterwards.
export async function writeLegacyMove(
  context: VaultContext,
  request: LegacyMoveRequest,
): Promise<LegacyMoveResult> {
  const before = await readMoveState(context, context.log.writer.db, request);

  if (before === null) {
    return 'kept';
  }

  const sealed = await sealEntryKey(request.key, before.publicKey);
  const entryKeyID = await writeSealedValue(context, 'entry_key', sealed);

  let wrapperKeyIDs: readonly string[] | null;

  try {
    wrapperKeyIDs = await commitMove(context, request, { entryKeyID, before });
  } catch (error) {
    // a key that this removal misses keeps its mark, and the next start removes it
    await removeSealedKeys(context, [entryKeyID]).catch(() => null);

    throw error;
  }

  if (wrapperKeyIDs === null) {
    await removeSealedKeys(context, [entryKeyID]);

    return 'kept';
  }

  await removeKeyRows(context, wrapperKeyIDs);

  await writeKeysDestroyed(
    context,
    { entryID: request.entryID, cause: 'copy_removed' },
    wrapperKeyIDs,
  );

  return 'moved';
}

interface MoveState {
  readonly secretKeyID: string;
  readonly version: number;
  readonly publicKey: string;

  // the digest of the lock public key that the entry key is sealed to
  readonly lockKey: string;

  // the key store ID of the wrapper that the request's key came out of
  readonly ownKeyID: string;
  readonly wrapperKeyIDs: readonly string[];
}

// What a move starts from, or null when the entry does not move: it is not locked for its own
// passkeys any more, the vault has no lock key pair, or the passkey that opened the key holds no
// live lock copy or no wrapper of the entry.
async function readMoveState(
  context: VaultContext,
  reader: VaultRowReader,
  request: LegacyMoveRequest,
): Promise<MoveState | null> {
  const entry = await readEntryByID(reader, request.entryID);

  const isLegacy =
    entry !== undefined &&
    entry.state !== 'forgotten' &&
    entry.is_locked === 1 &&
    entry.entry_key_id === null;

  if (!isLegacy) {
    return null;
  }

  const lock = await readVaultLock(reader);

  if (lock === null || lock.publicKey === null || lock.lockKey === null) {
    return null;
  }

  const copies = await readWrappedLockCopies(context, reader);
  const wrappers = await readWrappers(reader, entry.entry_id);

  const own = wrappers.find((wrapper) => wrapper.credential_id === request.credentialID);

  if (own === undefined || !copies.some((copy) => copy.credentialID === request.credentialID)) {
    return null;
  }

  return {
    secretKeyID: entry.secret_key_id,
    version: entry.version,
    publicKey: lock.publicKey,
    lockKey: lock.lockKey,
    ownKeyID: own.key_id,
    wrapperKeyIDs: wrappers.map((wrapper) => wrapper.key_id),
  };
}

interface MoveKeys {
  readonly entryKeyID: string;
  readonly before: MoveState;
}

// Names the sealed entry key and removes the wrappers in one transaction, and returns the wrappers'
// key store IDs; null when the vault changed since the key was sealed. An entry sealed to a lock
// key pair that a revoke replaced, or that the passkey holds no copy of, would open with nothing.
function commitMove(
  context: VaultContext,
  request: LegacyMoveRequest,
  keys: MoveKeys,
): Promise<readonly string[] | null> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const now = await readMoveState(context, tx, request);

    if (
      now === null ||
      now.lockKey !== keys.before.lockKey ||
      now.ownKeyID !== keys.before.ownKeyID
    ) {
      return null;
    }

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
          secretKeyID: now.secretKeyID,
          version: now.version,
          entryKeyID: keys.entryKeyID,
        }),
      },
    ]);

    await removeKeyMarks(tx, [keys.entryKeyID]);

    for (const keyID of now.wrapperKeyIDs) {
      await writeKeyMark(tx, context, keyID);
    }

    return now.wrapperKeyIDs;
  });
}
