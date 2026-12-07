import type { WriteTransaction } from '@heynixie/log/records';
import {
  removeRecordKey,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import type { APIContext, APITables, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { readClientAction } from '../utils/read-client-action';
import { writeClientAction } from '../utils/write-client-action';
import { parseRegistrationOrigin } from './parse-registration-origin';
import type { PendingRegistration } from './passkey-state';
import { readRegistrationCheck } from './read-registration-check';
import type {
  RegistrationAttempt,
  RegistrationRequest,
  RegistrationResult,
  VaultLockReader,
} from './types';

// Adds the passkey that the asking session's options allowed. The options work once, so a failed
// verification removes them. The client action lookup and the insert share one write transaction,
// so a concurrent duplicate sees the first row.
export async function writeRegistration(
  context: APIContext,
  caller: Identity,
  request: RegistrationRequest,
): Promise<RegistrationResult> {
  if (parseRegistrationOrigin(request.origin) === null) {
    return { status: 'origin_unsupported' };
  }

  const input = request.input;

  const attempt: RegistrationAttempt = {
    caller,
    request,
    inputHash: buildInputHash({
      credentialID: input.response.id,
      label: input.label ?? null,
      copy: input.copy ?? null,
    }),
  };

  const saved = await writeSavedCopy(context, attempt);

  if (saved === null) {
    return commitRegistration(context, attempt, null);
  }

  // The browser has made the passkey by now, so a registration that fails with its copy is tried
  // once more without it. One that committed before it threw answers the second try itself.
  try {
    return await commitRegistration(context, attempt, saved);
  } catch (error) {
    context.logger?.(
      'passkeys.lock_copy_refused',
      { keyID: saved.keyID, error: describeError(error) },
      'warn',
    );

    return commitRegistration(context, attempt, null);
  }
}

interface SavedCopy {
  readonly reader: VaultLockReader;
  readonly keyID: string;
}

// The copy goes to the key store before the registration's transaction, which names it. Every check
// of the registration runs first, so a registration that the transaction would refuse or answer
// from an earlier call writes nothing to the key store.
async function writeSavedCopy(
  context: APIContext,
  attempt: RegistrationAttempt,
): Promise<SavedCopy | null> {
  const copy = attempt.request.input.copy;
  const reader = context.readVaultLock?.() ?? null;

  if (copy === undefined || reader === null) {
    return null;
  }

  // a check or a write that throws drops the copy, and the passkey is added without one
  try {
    const isWanted = await probeCopyWanted(context, reader, attempt);

    return isWanted ? { reader, keyID: await reader.writeCopyValue(copy) } : null;
  } catch (error) {
    context.logger?.('passkeys.lock_copy_refused', { error: describeError(error) }, 'warn');

    return null;
  }
}

async function probeCopyWanted(
  context: APIContext,
  reader: VaultLockReader,
  attempt: RegistrationAttempt,
): Promise<boolean> {
  const pending = context.passkeys.registrations.get(attempt.caller.identityID);

  if (pending === undefined || pending.lockKey === null || pending.authorizedBy === 'code') {
    return false;
  }

  const check = await readRegistrationCheck(context, context.log.writer.db, attempt, pending);

  if (check.kind !== 'allowed') {
    return false;
  }

  return reader.probeCopyAllowance(context.log.writer.db, {
    authorizedBy: pending.authorizedBy,
    boundLockKey: pending.lockKey,
  });
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// What one transaction took or left outside the database, which a rollback does not undo
interface Held {
  // The key store ID of the registration record's label key, chosen before the transaction: the
  // key's row is written before the record's, so a failed record write leaves the key too.
  readonly labelKeyID: string;
  isLabelKeyAsked: boolean;
  isCopyNamed: boolean;

  // the options that the transaction took out of memory before its first write
  options: PendingRegistration | null;
}

// Runs the registration's transaction, then removes each key that it left with no row to name it:
// the saved copy of a registration that did not name it, and after a rollback the label's key too.
async function commitRegistration(
  context: APIContext,
  attempt: RegistrationAttempt,
  saved: SavedCopy | null,
): Promise<RegistrationResult> {
  const held: Held = {
    labelKeyID: crypto.randomUUID(),
    isLabelKeyAsked: false,
    isCopyNamed: false,
    options: null,
  };

  try {
    const result = await withWriteTransaction(context.log.writer, (tx) =>
      writeRegistrationRows(context, tx, { attempt, saved, held }),
    );

    if (saved !== null && !held.isCopyNamed) {
      await removeSavedCopy(context, saved);
    }

    return result;
  } catch (error) {
    // a throw can follow the commit, and the keys then belong to the registered passkey
    const landed = await readClientAction(
      context.log.writer.db,
      attempt.request.input.clientActionID,
    );

    if (landed === null) {
      const labelKeyID = held.isLabelKeyAsked ? held.labelKeyID : null;

      await removeLeftKeys(context, saved, labelKeyID);

      const identityID = attempt.caller.identityID;

      // the rollback wrote nothing, so the options still allow the same registration, sent again
      if (held.options !== null && !context.passkeys.registrations.has(identityID)) {
        context.passkeys.registrations.set(identityID, held.options);
      }
    }

    throw error;
  }
}

interface RegistrationWrite {
  readonly attempt: RegistrationAttempt;
  readonly saved: SavedCopy | null;
  readonly held: Held;
}

const maxLabelLength = 64;

async function writeRegistrationRows(
  context: APIContext,
  tx: WriteTransaction,
  write: RegistrationWrite,
): Promise<RegistrationResult> {
  const caller = write.attempt.caller;
  const input = write.attempt.request.input;
  const options = context.passkeys.registrations.get(caller.identityID);

  const check = await readRegistrationCheck(context, tx, write.attempt, options);

  if (check.kind === 'answered') {
    return check.result;
  }

  // options that the session asked for during the check belong to another registration
  if (context.passkeys.registrations.get(caller.identityID) === options) {
    context.passkeys.registrations.delete(caller.identityID);
  }

  if (check.kind === 'refused') {
    return check.result;
  }

  const pending = check.pending;
  const verified = check.verified;

  write.held.options = pending;

  const passkeyID = crypto.randomUUID();
  const now = context.clock.now();

  const label = (input.label ?? (caller.label === '' ? 'Passkey' : caller.label)).slice(
    0,
    maxLabelLength,
  );

  await tx
    .$extendTables<APITables>()
    .insertInto('passkeys')
    .values({
      passkey_id: passkeyID,
      credential_id: verified.credential.id,
      public_key: verified.credential.publicKey,
      user_handle: pending.userHandle,
      rp_id: pending.rpID,
      origin: pending.origin,
      sign_count: verified.credential.counter,
      backup_eligible: verified.credentialDeviceType === 'multiDevice' ? 1 : 0,
      backed_up: verified.credentialBackedUp ? 1 : 0,
      transports: JSON.stringify(input.response.response.transports ?? []),
      aaguid: verified.aaguid,
      label,
      registered_by: caller.identityID,
      authorized_by: pending.authorizedBy,
      registered_at: now,
      last_used_at: null,
      revoked_at: null,
    })
    .execute();

  write.held.isLabelKeyAsked = true;

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: 'passkey.registered',
      definitions: context.definitions(),
      payload: {
        passkeyID,
        registeredBy: caller.identityID,
        authorizedBy: pending.authorizedBy,
      },
      erasable: { label },
      keyID: write.held.labelKeyID,
    },
  ]);

  // the copy is named for the credential that the registration verified, never for one the
  // client names
  if (write.saved !== null && pending.lockKey !== null && pending.authorizedBy !== 'code') {
    write.held.isCopyNamed = await write.saved.reader.writeRegistrationCopy(tx, {
      keyID: write.saved.keyID,
      credentialID: verified.credential.id,
      boundLockKey: pending.lockKey,
      authorizedBy: pending.authorizedBy,
    });
  }

  await writeClientAction(tx, {
    clientActionID: input.clientActionID,
    procedure: 'passkeys.register',
    identityID: caller.identityID,
    inputHash: write.attempt.inputHash,
    result: { passkeyID },
    recordedAt: now,
  });

  return { status: 'registered', passkeyID };
}

// The mark of a saved value stays until the value is gone, so the next start removes one that this
// removal leaves behind.
async function removeSavedCopy(context: APIContext, saved: SavedCopy): Promise<void> {
  try {
    await saved.reader.removeCopyValue(saved.keyID);
  } catch (error) {
    context.logger?.(
      'passkeys.lock_copy_left',
      { keyID: saved.keyID, error: describeError(error) },
      'warn',
    );
  }
}

async function removeLeftKeys(
  context: APIContext,
  saved: SavedCopy | null,
  labelKeyID: string | null,
): Promise<void> {
  if (saved !== null) {
    await removeSavedCopy(context, saved);
  }

  if (labelKeyID === null) {
    return;
  }

  try {
    await removeRecordKey(context.log, labelKeyID);
  } catch (error) {
    context.logger?.(
      'passkeys.label_key_left',
      { keyID: labelKeyID, error: describeError(error) },
      'warn',
    );
  }
}
