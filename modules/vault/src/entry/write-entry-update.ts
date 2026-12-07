import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { toCardBudgetID } from '../card/to-card-budget-id';
import type { VaultCardHooks } from '../card/types';
import { buildSecretContext } from '../lock/build-secret-context';
import { encryptText } from '../lock/encrypt-text';
import type { EntryKeyOpening, KeyAnswer } from '../lock/open-entry-key';
import { openEntryKey } from '../lock/open-entry-key';
import { settleLegacyMove } from '../lock/settle-legacy-move';
import type { LegacyMoveRequest } from '../lock/write-legacy-move';
import { writeLegacyMove } from '../lock/write-legacy-move';
import { vaultGroupChangedCodec } from '../record/vault-group-changed-codec';
import { vaultSecretChangedCodec } from '../record/vault-secret-changed-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeKeyMark } from '../seal/write-key-mark';
import { writeKeyReservation } from '../seal/write-key-reservation';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { readGroupByName } from '../store/read-group-by-name';
import type { VaultContext } from '../types';
import { isSealedStale } from './is-sealed-stale';

export interface EntryUpdateRequest {
  readonly account: string;
  readonly group: string | undefined;
  readonly password: string | undefined;

  // a card's new monthly limit in USD micros, with the hooks that record it; only a card takes one
  readonly monthlyBudget?: { readonly micros: number; readonly hooks: VaultCardHooks };

  // what the call brings to open a locked entry's key; read only for a new secret on an entry that
  // is locked
  readonly keyAnswer?: KeyAnswer;

  // the entry's secret key, held open by the attempt that rotates the secret; it stands in for what
  // a call brings
  readonly key?: CryptoKey;
  readonly guard: WriteGuard;
}

export type EntryUpdateResult =
  | { readonly kind: 'updated' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'unknown_group' }

  // a password on a card, or a monthly budget on a password entry
  | { readonly kind: 'wrong_kind' }
  | { readonly kind: 'no_prf' }
  | { readonly kind: 'prf_mismatch' }
  | { readonly kind: 'no_copy' }
  | { readonly kind: 'bad_prf' }
  | { readonly kind: 'key_mismatch' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'refused' };

type CommitResult =
  | Exclude<EntryUpdateResult, { readonly kind: 'updated' }>
  | {
      readonly kind: 'done';
      readonly oldKeyID: string;

      // the key store IDs of the wrappers that a move onto the lock key pair replaced, or null when
      // the commit moved nothing
      readonly wrapperKeyIDs: readonly string[] | null;
    };

// Changes an entry's group, its secret or both. The version rises with each change, so an approval
// that named the old version no longer matches. A move onto the lock key pair shares the commit, so
// a move that fails leaves the old secret in place.
export async function writeEntryUpdate(
  context: VaultContext,
  request: EntryUpdateRequest,
): Promise<EntryUpdateResult> {
  const sealed =
    request.password === undefined ? null : await sealNewSecret(context, request, request.password);

  if (sealed !== null && 'kind' in sealed) {
    return sealed;
  }

  const secretKeyID = sealed === null ? null : sealed.keyID;
  const expectedKeyID = sealed === null ? null : sealed.expectedKeyID;
  const move = sealed === null ? null : sealed.opened;
  let outcome: CommitResult;

  try {
    outcome = await commitUpdate(context, request, { secretKeyID, expectedKeyID, move });
  } catch (error) {
    // a key that this removal misses keeps its mark, and the next start removes it
    if (secretKeyID !== null) {
      await removeSealedKeys(context, [secretKeyID]).catch(() => null);
    }

    if (move !== null) {
      await settleLegacyMove(context, move.entryKeyID, null).catch(() => null);
    }

    throw error;
  }

  if (outcome.kind !== 'done') {
    if (secretKeyID !== null) {
      await removeSealedKeys(context, [secretKeyID]);
    }

    if (move !== null) {
      await settleLegacyMove(context, move.entryKeyID, null);
    }

    return outcome;
  }

  if (secretKeyID !== null) {
    await removeSealedKeys(context, [outcome.oldKeyID]);
  }

  if (move !== null) {
    const moved =
      outcome.wrapperKeyIDs === null
        ? null
        : { entryID: move.entryID, wrapperKeyIDs: outcome.wrapperKeyIDs };

    // the update has committed, and a key that this misses keeps its mark for the next start
    await settleLegacyMove(context, move.entryKeyID, moved).catch(() => null);
  }

  return { kind: 'updated' };
}

interface SealedSecret {
  readonly keyID: string;

  // the secret key of a locked entry that the new secret was sealed under, which a lock, an unlock or
  // another new secret since then replaces; null for an entry that was not locked
  readonly expectedKeyID: string | null;

  // The key that the call's own PRF output opened, of an entry locked for its own passkeys, with a
  // key store ID reserved for its move onto the lock key pair. Null for any other entry, and for a
  // key that an attempt held open.
  readonly opened: LegacyMoveRequest | null;
}

type SealRefusal = Extract<
  EntryUpdateResult,
  {
    readonly kind:
      | 'not_found'
      | 'forgotten'
      | 'wrong_kind'
      | 'no_prf'
      | 'prf_mismatch'
      | 'no_copy'
      | 'bad_prf'
      | 'key_mismatch';
  }
>;

async function sealNewSecret(
  context: VaultContext,
  request: EntryUpdateRequest,
  password: string,
): Promise<SealedSecret | SealRefusal> {
  const entry = await readEntryByAccount(context.log.writer.db, request.account);

  if (entry === undefined) {
    return { kind: 'not_found' };
  }

  if (entry.state === 'forgotten') {
    return { kind: 'forgotten' };
  }

  if (entry.kind === 'card') {
    return { kind: 'wrong_kind' };
  }

  if (entry.is_locked === 0) {
    return {
      keyID: await writeSealedValue(context, 'secret', password),
      expectedKeyID: null,
      opened: null,
    };
  }

  const opening =
    request.key === undefined
      ? await openEntryKey(context, entry, request.keyAnswer)
      : ({ kind: 'opened', key: request.key, secret: null } satisfies EntryKeyOpening);

  if (opening.kind !== 'opened') {
    return opening;
  }

  const sealed = await encryptText(opening.key, buildSecretContext(entry.entry_id), password);

  const isOwnOpening =
    request.key === undefined && request.keyAnswer !== undefined && entry.entry_key_id === null;

  return {
    keyID: await writeSealedValue(context, 'locked_secret', sealed),
    expectedKeyID: entry.secret_key_id,
    opened: isOwnOpening
      ? {
          entryID: entry.entry_id,
          credentialID: request.keyAnswer.credentialID,
          key: opening.key,
          entryKeyID: await writeKeyReservation(context),
        }
      : null,
  };
}

interface NewSecret {
  readonly secretKeyID: string | null;

  // the key that a locked entry's new secret was sealed under; null when the entry was not locked
  readonly expectedKeyID: string | null;

  // the move onto the lock key pair that the commit makes with the new secret, or null
  readonly move: LegacyMoveRequest | null;
}

function commitUpdate(
  context: VaultContext,
  request: EntryUpdateRequest,
  newSecret: NewSecret,
): Promise<CommitResult> {
  const secretKeyID = newSecret.secretKeyID;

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

    if (request.monthlyBudget !== undefined && entry.kind !== 'card') {
      return { kind: 'wrong_kind' };
    }

    if (secretKeyID !== null && isSealedStale(entry, newSecret.expectedKeyID)) {
      return { kind: 'changed' };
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

    if (request.monthlyBudget !== undefined) {
      await request.monthlyBudget.hooks.writeBudgetSet(tx, {
        account: entry.account,
        budgetID: toCardBudgetID(entry.account),
        limitMicros: request.monthlyBudget.micros,
      });
    }

    // the move reads the entry again, so it seals the entry as the records above left it
    const wrapperKeyIDs =
      newSecret.move === null ? null : await writeLegacyMove(tx, context, newSecret.move);

    return { kind: 'done', oldKeyID: entry.secret_key_id, wrapperKeyIDs };
  });
}
