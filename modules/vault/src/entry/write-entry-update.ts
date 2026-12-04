import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultGroupChangedCodec } from '../record/vault-group-changed-codec';
import { vaultSecretChangedCodec } from '../record/vault-secret-changed-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeKeyMark } from '../seal/write-key-mark';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { readGroupByName } from '../store/read-group-by-name';
import type { VaultContext } from '../types';

export interface EntryUpdateRequest {
  readonly account: string;
  readonly group: string | undefined;
  readonly password: string | undefined;
  readonly guard: WriteGuard;
}

export type EntryUpdateResult =
  | { readonly kind: 'updated' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'unknown_group' }
  | { readonly kind: 'refused' };

type CommitResult =
  | Exclude<EntryUpdateResult, { readonly kind: 'updated' }>
  | { readonly kind: 'done'; readonly oldKeyID: string };

// Changes an entry's group, its secret or both. The version rises with each change, so an approval
// that named the old version no longer matches. A new secret gets a new key. The commit marks the
// old key, so a stop before its removal leaves the mark for the next start.
export async function writeEntryUpdate(
  context: VaultContext,
  request: EntryUpdateRequest,
): Promise<EntryUpdateResult> {
  const secretKeyID =
    request.password === undefined
      ? null
      : await writeSealedValue(context, 'secret', request.password);

  let outcome: CommitResult;

  try {
    outcome = await commitUpdate(context, request, secretKeyID);
  } catch (error) {
    // a key that this removal misses keeps its mark, and the next start removes it
    if (secretKeyID !== null) {
      await removeSealedKeys(context, [secretKeyID]).catch(() => null);
    }

    throw error;
  }

  if (outcome.kind !== 'done') {
    if (secretKeyID !== null) {
      await removeSealedKeys(context, [secretKeyID]);
    }

    return outcome;
  }

  if (secretKeyID !== null) {
    await removeSealedKeys(context, [outcome.oldKeyID]);
  }

  return { kind: 'updated' };
}

function commitUpdate(
  context: VaultContext,
  request: EntryUpdateRequest,
  secretKeyID: string | null,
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

    const group =
      request.group === undefined ? undefined : await readGroupByName(tx, request.group);

    if (request.group !== undefined && group === undefined) {
      return { kind: 'unknown_group' };
    }

    const definitions = context.definitions();
    const inputs = [];
    let version = entry.version;

    if (group !== undefined && group.group_id !== entry.group_id) {
      version += 1;

      inputs.push({
        kind: vaultGroupChangedCodec.kind,
        definitions,
        payload: vaultGroupChangedCodec.encode({
          entryID: entry.entry_id,
          groupID: group.group_id,
          version,
        }),
      });
    }

    if (secretKeyID !== null) {
      version += 1;

      inputs.push({
        kind: vaultSecretChangedCodec.kind,
        definitions,
        payload: vaultSecretChangedCodec.encode({
          entryID: entry.entry_id,
          secretKeyID,
          version,
        }),
      });

      await removeKeyMarks(tx, [secretKeyID]);
      await writeKeyMark(tx, context, entry.secret_key_id);
    }

    if (inputs.length > 0) {
      await writeRecordsInTransaction(tx, context.log, inputs);
    }

    return { kind: 'done', oldKeyID: entry.secret_key_id };
  });
}
