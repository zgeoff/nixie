import type { APIContext, Identity } from '../types';
import type { Assertion, ChallengeFor } from './challenge-for';
import { parseClientData } from './parse-client-data';

// Returns null for a challenge that the caller's session never asked for, and takes nothing: the
// passkey check still removes the challenge and compares the binding. Read from the result only a
// value that the server bound at issue, and build the kind and the op of the checked binding.
export function readPendingBinding(
  context: Pick<APIContext, 'passkeys'>,
  caller: Pick<Identity, 'identityID'>,
  assertion: Assertion,
): ChallengeFor | null {
  const clientData = parseClientData(assertion.response.clientDataJSON);

  if (clientData === null) {
    return null;
  }

  const pending = context.passkeys.challenges.get(clientData.challenge);

  return pending === undefined || pending.identityID !== caller.identityID ? null : pending.binding;
}
