import { queueCommitHook } from '@heynixie/log/records';
import type { PasskeyFailure, PasskeyRefusal } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import type { APIContext, Identity } from '../types';
import type { Assertion, ChallengeFor } from './challenge-for';
import type { AfterAssertion } from './create-passkey-check';
import { createPasskeyCheck } from './create-passkey-check';
import { findPasskeyWindow } from './find-passkey-window';
import { openPasskeyWindow } from './open-passkey-window';
import { readLivePasskeys } from './read-live-passkeys';

interface PasskeyRequest<Refusal> {
  readonly caller: Identity;
  readonly binding: ChallengeFor;
  readonly assertion: Assertion | undefined;

  // What the call checks beside a passed assertion, such as the key that opens a locked entry. It
  // runs only for an assertion, never for a check that an open window covers.
  readonly after?: AfterAssertion<Refusal>;
}

// passkeyID is the passkey whose assertion passed, or, when an open window covered the check and
// no assertion ran, the passkey that opened the window
export type PasskeyOutcome =
  | { readonly passkeyID: string }
  | PasskeyRefusal
  | { readonly error: 'PASSKEY_FAILED'; readonly reason: PasskeyFailure };

// The one passkey check, which every gated path calls inside its write transaction. A passed
// assertion opens the session's window once the transaction commits, so a rollback leaves it shut.
// A check that the window covers writes nothing, and neither does one whose `after` refuses.
export async function checkPasskey<Refusal extends object = never>(
  context: APIContext,
  tx: Transaction<unknown>,
  request: PasskeyRequest<Refusal>,
): Promise<PasskeyOutcome | Refusal> {
  const live = await readLivePasskeys(tx);

  if (live.length === 0) {
    return { error: 'NO_PASSKEY' };
  }

  if (request.assertion === undefined) {
    const passkeyID = findPasskeyWindow(context, {
      identityID: request.caller.identityID,
      binding: request.binding,
      livePasskeyIDs: live.map((row) => row.passkey_id),
    });

    return passkeyID === null ? { error: 'PASSKEY_REQUIRED' } : { passkeyID };
  }

  const verdict = await createPasskeyCheck(context, request.after).verify(
    tx,
    request.caller,
    request.binding,
    request.assertion,
  );

  if (!('passkeyID' in verdict)) {
    return verdict;
  }

  const passkeyID = verdict.passkeyID;

  queueCommitHook(tx, () => {
    openPasskeyWindow(context, { identityID: request.caller.identityID, passkeyID });
  });

  return { passkeyID };
}
