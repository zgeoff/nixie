import type { WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { APIContext, APITables, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { writeClientAction } from '../utils/write-client-action';
import { parseRegistrationOrigin } from './parse-registration-origin';
import { readRegistrationCheck } from './read-registration-check';
import type {
  RegistrationAttempt,
  RegistrationRequest,
  RegistrationResult,
  VaultLockReader,
} from './types';

interface WrittenRegistration {
  readonly result: RegistrationResult;

  // true when the transaction named the saved copy for the new passkey
  readonly isCopyNamed: boolean;
}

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

  let written: WrittenRegistration;

  try {
    written = await withWriteTransaction(context.log.writer, (tx) =>
      writeRegistrationRows(context, tx, attempt, saved),
    );
  } catch (error) {
    // the transaction queues nothing that runs after its commit, so a throw rolled it back
    if (saved !== null) {
      await removeSavedCopy(context, saved);
    }

    throw error;
  }

  if (saved !== null && !written.isCopyNamed) {
    await removeSavedCopy(context, saved);
  }

  return written.result;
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
  const pending = context.passkeys.registrations.get(attempt.caller.identityID);

  if (
    copy === undefined ||
    reader === null ||
    pending === undefined ||
    pending.lockKey === null ||
    pending.authorizedBy === 'code'
  ) {
    return null;
  }

  const check = await readRegistrationCheck(context, context.log.writer.db, attempt, pending);

  if (check.kind !== 'allowed') {
    return null;
  }

  const isAllowed = await reader.probeCopyAllowance(context.log.writer.db, {
    authorizedBy: pending.authorizedBy,
    boundLockKey: pending.lockKey,
  });

  return isAllowed ? { reader, keyID: await reader.writeCopyValue(copy) } : null;
}

const maxLabelLength = 64;

async function writeRegistrationRows(
  context: APIContext,
  tx: WriteTransaction,
  attempt: RegistrationAttempt,
  saved: SavedCopy | null,
): Promise<WrittenRegistration> {
  const caller = attempt.caller;
  const input = attempt.request.input;
  const options = context.passkeys.registrations.get(caller.identityID);

  const check = await readRegistrationCheck(context, tx, attempt, options);

  if (check.kind === 'answered') {
    return { result: check.result, isCopyNamed: false };
  }

  // options that the session asked for during the check belong to another registration
  if (context.passkeys.registrations.get(caller.identityID) === options) {
    context.passkeys.registrations.delete(caller.identityID);
  }

  if (check.kind === 'refused') {
    return { result: check.result, isCopyNamed: false };
  }

  const pending = check.pending;
  const verified = check.verified;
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
    },
  ]);

  // the copy is named for the credential that the registration verified, never for one the
  // client names
  let isCopyNamed = false;

  if (saved !== null && pending.lockKey !== null && pending.authorizedBy !== 'code') {
    isCopyNamed = await saved.reader.writeRegistrationCopy(tx, {
      keyID: saved.keyID,
      credentialID: verified.credential.id,
      boundLockKey: pending.lockKey,
      authorizedBy: pending.authorizedBy,
    });
  }

  await writeClientAction(tx, {
    clientActionID: input.clientActionID,
    procedure: 'passkeys.register',
    identityID: caller.identityID,
    inputHash: attempt.inputHash,
    result: { passkeyID },
    recordedAt: now,
  });

  return { result: { status: 'registered', passkeyID }, isCopyNamed };
}

// The mark of a saved value stays until the value is gone, so the next start removes one that this
// removal leaves behind.
async function removeSavedCopy(context: APIContext, saved: SavedCopy): Promise<void> {
  try {
    await saved.reader.removeCopyValue(saved.keyID);
  } catch (error) {
    context.logger?.(
      'passkeys.lock_copy_left',
      { keyID: saved.keyID, error: error instanceof Error ? error.message : String(error) },
      'warn',
    );
  }
}
