import type { ContractInputs } from '@heynixie/contract';
import type { WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { verifyRegistrationResponse } from '@simplewebauthn/server';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import type { APIContext, APITables, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { probeLiveIdentity } from '../utils/probe-live-identity';
import { readClientAction } from '../utils/read-client-action';
import { writeClientAction } from '../utils/write-client-action';
import { parseRegistrationOrigin } from './parse-registration-origin';
import { challengeLifetimeMs, maxLivePasskeys } from './passkey-state';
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

  const saved = await writeSavedCopy(context, caller, request.input.copy);

  if (saved === null) {
    return commitRegistration(context, caller, request, () => Promise.resolve());
  }

  const named = { current: false };

  try {
    const result = await commitRegistration(context, caller, request, async (tx, copy) => {
      named.current = await saved.reader.writeRegistrationCopy(tx, {
        ...copy,
        keyID: saved.keyID,
      });
    });

    if (!named.current) {
      await removeSavedCopy(context, saved);
    }

    return result;
  } catch (error) {
    await removeSavedCopy(context, saved);

    throw error;
  }
}

interface SavedCopy {
  readonly reader: VaultLockReader;
  readonly keyID: string;
}

// The copy goes to the key store before the registration's transaction, which names it. It is saved
// only for a registration that could name it: one that a passkey's tap allowed, on a challenge that
// returned a lock key pair.
async function writeSavedCopy(
  context: APIContext,
  caller: Identity,
  copy: string | undefined,
): Promise<SavedCopy | null> {
  const reader = context.readVaultLock?.() ?? null;
  const pending = context.passkeys.registrations.get(caller.identityID);

  if (
    copy === undefined ||
    reader === null ||
    pending === undefined ||
    pending.lockKey === null ||
    pending.authorizedBy === 'code'
  ) {
    return null;
  }

  return { reader, keyID: await reader.writeCopyValue(copy) };
}

type NameCopy = (tx: WriteTransaction, copy: Omit<RegistrationCopy, 'keyID'>) => Promise<void>;

const maxLabelLength = 64;

function commitRegistration(
  context: APIContext,
  caller: Identity,
  request: RegistrationRequest,
  nameCopy: NameCopy,
): Promise<RegistrationResult> {
  const input = request.input;
  const inputHash = buildInputHash({ credentialID: input.response.id, label: input.label ?? null });

  return withWriteTransaction(context.log.writer, async (tx): Promise<RegistrationResult> => {
    const earlier = await readClientAction(tx, input.clientActionID);

    if (earlier !== null) {
      return earlier.procedure === 'passkeys.register' &&
        earlier.identityID === caller.identityID &&
        earlier.inputHash === inputHash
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
    if (pending.lockKey !== null && pending.authorizedBy !== 'code') {
      await nameCopy(tx, {
        credentialID: verified.credential.id,
        boundLockKey: pending.lockKey,
        authorizedBy: pending.authorizedBy,
      });
    }

    await writeClientAction(tx, {
      clientActionID: input.clientActionID,
      procedure: 'passkeys.register',
      identityID: caller.identityID,
      inputHash,
      result: { passkeyID },
      recordedAt: now,
    });

    return { status: 'registered', passkeyID };
  });
}

interface PendingRegistration {
  readonly challenge: string;
  readonly origin: string;
  readonly rpID: string;
}

async function verifyResponse(response: RegistrationResponseJSON, pending: PendingRegistration) {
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

function isSameHandle(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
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
