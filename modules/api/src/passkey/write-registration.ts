import type { ContractInputs } from '@heynixie/contract';
import type { LogTables, WriteTransaction } from '@heynixie/log/records';
import {
  removeRecordKey,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import { verifyRegistrationResponse } from '@simplewebauthn/server';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import invariant from 'tiny-invariant';
import type { APIContext, APITables, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { probeLiveIdentity } from '../utils/probe-live-identity';
import { readClientAction } from '../utils/read-client-action';
import { writeClientAction } from '../utils/write-client-action';
import { parseRegistrationOrigin } from './parse-registration-origin';
import { challengeLifetimeMs, maxLivePasskeys } from './passkey-state';
import type { PendingRegistration } from './passkey-state';
import { readAllPasskeys } from './read-all-passkeys';
import type { RegistrationCopy, VaultLockReader } from './types';

type RegistrationInput = ContractInputs['passkeys']['register'];

export type RegistrationResult =
  | { readonly status: 'registered'; readonly passkeyID: string }
  | { readonly status: 'failed'; readonly reason: string }
  | { readonly status: 'too_many' }
  | { readonly status: 'reused' }
  | { readonly status: 'origin_unsupported' }
  | { readonly status: 'unauthorized' };

interface RegistrationRequest {
  readonly input: RegistrationInput;
  readonly origin: string | undefined;
}

interface Attempt {
  readonly caller: Identity;
  readonly request: RegistrationRequest;
  readonly inputHash: string;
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

  const attempt: Attempt = {
    caller,
    request,
    inputHash: buildInputHash({
      credentialID: input.response.id,
      label: input.label ?? null,
      copy: input.copy ?? null,
    }),
  };

  const pending = context.passkeys.registrations.get(caller.identityID);

  const saved = await writeSavedCopy(context, attempt, pending);

  if (saved === null) {
    return commitRegistration(context, attempt, null);
  }

  // a copy that cannot be named never stops the add: the passkey is then added without one
  try {
    return await commitRegistration(context, attempt, saved);
  } catch (error) {
    if (!(error instanceof CopyNamingError)) {
      throw error;
    }

    context.logger?.(
      'passkeys.lock_copy_refused',
      { keyID: saved.keyID, error: describeError(error.cause) },
      'warn',
    );

    // the failed transaction wrote nothing, so the options it took still allow the passkey
    if (pending !== undefined && !context.passkeys.registrations.has(caller.identityID)) {
      context.passkeys.registrations.set(caller.identityID, pending);
    }

    return commitRegistration(context, attempt, null);
  }
}

interface SavedCopy {
  readonly reader: VaultLockReader;
  readonly keyID: string;
}

// The copy goes to the key store before the registration's transaction, which names it. Every check
// that needs no write runs first, so a registration that is stale, fails its verification or was
// allowed by a passkey with no lock copy writes nothing.
async function writeSavedCopy(
  context: APIContext,
  attempt: Attempt,
  pending: PendingRegistration | undefined,
): Promise<SavedCopy | null> {
  const copy = attempt.request.input.copy;
  const reader = context.readVaultLock?.() ?? null;

  if (copy === undefined || reader === null || pending === undefined) {
    return null;
  }

  // a check or a write that throws drops the copy, and the passkey is added without one
  try {
    const isWanted = await probeCopyWanted(context, reader, attempt.request, pending);

    return isWanted ? { reader, keyID: await reader.writeCopyValue(copy) } : null;
  } catch (error) {
    context.logger?.('passkeys.lock_copy_refused', { error: describeError(error) }, 'warn');

    return null;
  }
}

async function probeCopyWanted(
  context: APIContext,
  reader: VaultLockReader,
  request: RegistrationRequest,
  pending: PendingRegistration,
): Promise<boolean> {
  if (
    pending.lockKey === null ||
    pending.authorizedBy === 'code' ||
    context.clock.now() - pending.issuedAt >= challengeLifetimeMs ||
    parseRegistrationOrigin(request.origin)?.origin !== pending.origin
  ) {
    return false;
  }

  const verified = await verifyResponse(toRegistrationResponse(request.input.response), pending);

  if (verified === null) {
    return false;
  }

  return reader.probeCopyAllowance(context.log.writer.db, {
    authorizedBy: pending.authorizedBy,
    boundLockKey: pending.lockKey,
  });
}

async function verifyResponse(
  response: RegistrationResponseJSON,
  pending: Pick<PendingRegistration, 'challenge' | 'origin' | 'rpID'>,
) {
  try {
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: pending.origin,
      expectedRPID: pending.rpID,
      requireUserVerification: true,
    });

    return result.verified ? result.registrationInfo : null;
  } catch {
    return null;
  }
}

function toRegistrationResponse(response: RegistrationInput['response']): RegistrationResponseJSON {
  const inner = response.response;

  return {
    id: response.id,
    rawId: response.rawId,
    type: response.type,

    // verification reads no client extension result
    clientExtensionResults: {},
    response: {
      clientDataJSON: inner.clientDataJSON,
      attestationObject: inner.attestationObject,
      ...(inner.authenticatorData === undefined
        ? {}
        : { authenticatorData: inner.authenticatorData }),
      ...(inner.transports === undefined ? {} : { transports: inner.transports }),
      ...(inner.publicKeyAlgorithm === undefined
        ? {}
        : { publicKeyAlgorithm: inner.publicKeyAlgorithm }),
      ...(inner.publicKey === undefined ? {} : { publicKey: inner.publicKey }),
    },
    ...(response.authenticatorAttachment === undefined
      ? {}
      : { authenticatorAttachment: response.authenticatorAttachment }),
  };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// What one transaction put in the key store or named there, which a rollback does not undo
interface WrittenKeys {
  // the key of the registration record's label
  labelKeyID: string | null;
  isCopyNamed: boolean;
}

// Runs the registration's transaction, then removes each key that it left with no row to name it:
// the saved copy of a registration that did not name it, and after a rollback the label's key too.
async function commitRegistration(
  context: APIContext,
  attempt: Attempt,
  saved: SavedCopy | null,
): Promise<RegistrationResult> {
  const written: WrittenKeys = { labelKeyID: null, isCopyNamed: false };

  try {
    const result = await withWriteTransaction(context.log.writer, (tx) =>
      writeRegistrationRows(context, tx, { attempt, saved, written }),
    );

    if (saved !== null && !written.isCopyNamed) {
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
      await removeLeftKeys(context, saved, written.labelKeyID);
    }

    throw error;
  }
}

interface RegistrationWrite {
  readonly attempt: Attempt;
  readonly saved: SavedCopy | null;
  readonly written: WrittenKeys;
}

const maxLabelLength = 64;

async function writeRegistrationRows(
  context: APIContext,
  tx: WriteTransaction,
  write: RegistrationWrite,
): Promise<RegistrationResult> {
  const caller = write.attempt.caller;
  const request = write.attempt.request;
  const input = request.input;

  const earlier = await readClientAction(tx, input.clientActionID);

  if (earlier !== null) {
    return earlier.procedure === 'passkeys.register' &&
      earlier.identityID === caller.identityID &&
      earlier.inputHash === write.attempt.inputHash
      ? { status: 'registered', passkeyID: String(earlier.result['passkeyID']) }
      : { status: 'reused' };
  }

  const pending = context.passkeys.registrations.get(caller.identityID);

  context.passkeys.registrations.delete(caller.identityID);

  if (pending === undefined || context.clock.now() - pending.issuedAt >= challengeLifetimeMs) {
    return { status: 'failed', reason: 'unknown_options' };
  }

  if (parseRegistrationOrigin(request.origin)?.origin !== pending.origin) {
    return { status: 'failed', reason: 'origin_changed' };
  }

  const verified = await verifyResponse(toRegistrationResponse(input.response), pending);

  if (verified === null) {
    return { status: 'failed', reason: 'verification' };
  }

  if (!(await probeLiveIdentity(tx, context, caller.identityID))) {
    return { status: 'unauthorized' };
  }

  const known = await readAllPasskeys(tx);

  const live = known.filter((row) => row.revoked_at === null);

  if (live.length >= maxLivePasskeys) {
    return { status: 'too_many' };
  }

  if (live.some((row) => row.origin !== pending.origin)) {
    return { status: 'failed', reason: 'origin_changed' };
  }

  // every passkey of the owner shares one user handle
  if (known.some((row) => !isSameHandle(row.user_handle, pending.userHandle))) {
    return { status: 'failed', reason: 'user_handle_changed' };
  }

  // a revoke that committed before this write leaves the authorizing passkey dead
  if (
    pending.authorizedBy !== 'code' &&
    !live.some((row) => row.passkey_id === pending.authorizedBy)
  ) {
    return { status: 'failed', reason: 'authorizing_passkey_revoked' };
  }

  if (live.some((row) => row.credential_id === verified.credential.id)) {
    return { status: 'failed', reason: 'duplicate' };
  }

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

  const [registered] = await writeRecordsInTransaction(tx, context.log, [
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

  invariant(registered !== undefined, 'one record is written for one input');

  write.written.labelKeyID = await readRecordKeyID(tx, registered.sequence);

  // the copy is named for the credential that the registration verified, never for one the
  // client names
  if (write.saved !== null && pending.lockKey !== null && pending.authorizedBy !== 'code') {
    write.written.isCopyNamed = await writeCopyName(tx, write.saved, {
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

function isSameHandle(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

async function readRecordKeyID(tx: WriteTransaction, sequence: number): Promise<string | null> {
  const row = await tx
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('key_id')
    .where('sequence', '=', sequence)
    .executeTakeFirstOrThrow();

  return row.key_id;
}

// A failure to name the copy, which rolls the registration's transaction back
class CopyNamingError extends Error {
  public constructor(cause: unknown) {
    super('the lock copy of a new passkey could not be named', { cause });

    this.name = 'CopyNamingError';
  }
}

type CopyName = Omit<RegistrationCopy, 'keyID'>;

async function writeCopyName(
  tx: WriteTransaction,
  saved: SavedCopy,
  name: CopyName,
): Promise<boolean> {
  try {
    return await saved.reader.writeRegistrationCopy(tx, { ...name, keyID: saved.keyID });
  } catch (error) {
    throw new CopyNamingError(error);
  }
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
