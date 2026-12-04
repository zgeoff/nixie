import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultLockChangedCodec } from '../record/vault-lock-changed-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeKeyRows } from '../seal/remove-key-rows';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeKeyMark } from '../seal/write-key-mark';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext, VaultTables } from '../types';
import type { PRFAnswer } from './open-secret-key';
import { openSecretKey } from './open-secret-key';
import { readLockedSecret } from './read-locked-secret';
import { readWrappers } from './read-wrappers';
import { writeKeysDestroyed } from './write-keys-destroyed';

export interface EntryUnlockRequest {
  readonly account: string;
  readonly prf: PRFAnswer;
  readonly guard: WriteGuard;
}

export type EntryUnlockResult =
  | { readonly kind: 'unlocked'; readonly destroyedSequence: number }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'not_locked' }
  | { readonly kind: 'no_copy' }
  | { readonly kind: 'bad_prf' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'refused' };

type CommitResult =
  | Exclude<EntryUnlockResult, { readonly kind: 'unlocked' }>
  | { readonly kind: 'done'; readonly oldKeyIDs: readonly string[] };

// Unlocks an entry with a passkey that holds a copy: a new secret key that the key store holds
// unwrapped again, and no wrapper left. The old sealed secret and every wrapper go after the commit,
// and the record that makes a backup due follows them.
export async function writeEntryUnlock(
  context: VaultContext,
  request: EntryUnlockRequest,
): Promise<EntryUnlockResult> {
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

  const opening = await openSecretKey(context, row.entry_id, request.prf);

  if (opening.kind !== 'opened') {
    return opening;
  }

  const secret = await readLockedSecret(
    context,
    { entryID: row.entry_id, secretKeyID: row.secret_key_id },
    opening.key,
  );

  if (secret === null) {
    return { kind: 'bad_prf' };
  }

  const secretKeyID = await writeSealedValue(context, 'secret', secret);

  let outcome: CommitResult;

  try {
    outcome = await commitUnlock(context, request, secretKeyID, row.secret_key_id);
  } catch (error) {
    await removeSealedKeys(context, [secretKeyID]).catch(() => null);

    throw error;
  }

  if (outcome.kind !== 'done') {
    await removeSealedKeys(context, [secretKeyID]);

    return outcome;
  }

  await removeKeyRows(context, outcome.oldKeyIDs);

  return {
    kind: 'unlocked',
    destroyedSequence: await writeKeysDestroyed(
      context,
      { entryID: row.entry_id, cause: 'unlock' },
      outcome.oldKeyIDs,
    ),
  };
}

function commitUnlock(
  context: VaultContext,
  request: EntryUnlockRequest,
  secretKeyID: string,
  expectedKeyID: string,
): Promise<CommitResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<CommitResult> => {
    if (!(await request.guard(tx))) {
      return { kind: 'refused' };
    }

    const entry = await readEntryByAccount(tx, request.account);

    if (entry === undefined) {
      return { kind: 'not_found' };
    }

    if (entry.state === 'forgotten') {
      return { kind: 'forgotten' };
    }

    if (entry.is_locked === 0) {
      return { kind: 'not_locked' };
    }

    if (entry.secret_key_id !== expectedKeyID) {
      return { kind: 'changed' };
    }

    const wrappers = await readWrappers(tx, entry.entry_id);

    await tx
      .$extendTables<VaultTables>()
      .deleteFrom('locked_wrappers')
      .where('entry_id', '=', entry.entry_id)
      .execute();

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultLockChangedCodec.kind,
        definitions: context.definitions(),
        payload: vaultLockChangedCodec.encode({
          entryID: entry.entry_id,
          isLocked: false,
          secretKeyID,
          version: entry.version + 1,
        }),
      },
    ]);

    await removeKeyMarks(tx, [secretKeyID]);

    const oldKeyIDs = [entry.secret_key_id, ...wrappers.map((wrapper) => wrapper.key_id)];

    for (const keyID of oldKeyIDs) {
      await writeKeyMark(tx, context, keyID);
    }

    return { kind: 'done', oldKeyIDs };
  });
}
