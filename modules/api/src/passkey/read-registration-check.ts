import { verifyRegistrationResponse } from '@simplewebauthn/server';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import type { Kysely } from 'kysely';
import type { APIContext } from '../types';
import { probeLiveIdentity } from '../utils/probe-live-identity';
import { readClientAction } from '../utils/read-client-action';
import { parseRegistrationOrigin } from './parse-registration-origin';
import { challengeLifetimeMs, maxLivePasskeys } from './passkey-state';
import type { PendingRegistration } from './passkey-state';
import { readAllPasskeys } from './read-all-passkeys';
import type { RegistrationAttempt, RegistrationCheck, RegistrationRequest } from './types';

// Runs every check of one registration, and writes nothing. Outside a write transaction the answer
// holds for now only, so the transaction that adds the passkey asks again.
export async function readRegistrationCheck(
  context: APIContext,
  reader: Kysely<unknown>,
  attempt: RegistrationAttempt,
  pending: PendingRegistration | undefined,
): Promise<RegistrationCheck> {
  const caller = attempt.caller;
  const request = attempt.request;

  const earlier = await readClientAction(reader, request.input.clientActionID);

  if (earlier !== null) {
    return {
      kind: 'answered',
      result:
        earlier.procedure === 'passkeys.register' &&
        earlier.identityID === caller.identityID &&
        earlier.inputHash === attempt.inputHash
          ? { status: 'registered', passkeyID: String(earlier.result['passkeyID']) }
          : { status: 'reused' },
    };
  }

  if (pending === undefined || context.clock.now() - pending.issuedAt >= challengeLifetimeMs) {
    return buildFailure('unknown_options');
  }

  if (parseRegistrationOrigin(request.origin)?.origin !== pending.origin) {
    return buildFailure('origin_changed');
  }

  const verified = await verifyResponse(toRegistrationResponse(request.input.response), pending);

  if (verified === null) {
    return buildFailure('verification');
  }

  if (!(await probeLiveIdentity(reader, context, caller.identityID))) {
    return { kind: 'refused', result: { status: 'unauthorized' } };
  }

  const known = await readAllPasskeys(reader);

  const live = known.filter((row) => row.revoked_at === null);

  if (live.length >= maxLivePasskeys) {
    return { kind: 'refused', result: { status: 'too_many' } };
  }

  if (live.some((row) => row.origin !== pending.origin)) {
    return buildFailure('origin_changed');
  }

  // every passkey of the owner shares one user handle
  if (known.some((row) => !isSameHandle(row.user_handle, pending.userHandle))) {
    return buildFailure('user_handle_changed');
  }

  // a revoke that committed before this check leaves the authorizing passkey dead
  if (
    pending.authorizedBy !== 'code' &&
    !live.some((row) => row.passkey_id === pending.authorizedBy)
  ) {
    return buildFailure('authorizing_passkey_revoked');
  }

  if (live.some((row) => row.credential_id === verified.credential.id)) {
    return buildFailure('duplicate');
  }

  return { kind: 'allowed', pending, verified };
}

function buildFailure(reason: string): RegistrationCheck {
  return { kind: 'refused', result: { status: 'failed', reason } };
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

function toRegistrationResponse(
  response: RegistrationRequest['input']['response'],
): RegistrationResponseJSON {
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
