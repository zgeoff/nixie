import type { ContractClient, ContractInputs, PRFUnlock } from '@heynixie/contract';
import { startAssertion } from './start-assertion';

type ChallengeFor = ContractInputs['passkeys']['challenge']['for'];

type Assertion = NonNullable<ContractInputs['approvals']['answerProposal']['passkey']>;

export interface LockedTap {
  readonly passkey: Assertion;

  // the PRF output of the same assertion; absent when the passkey returned none. The caller sends it
  // with the request and keeps no copy: it lives in this one object.
  readonly prf?: PRFUnlock;
}

// Asks the passkey for an assertion on a locked-entry check and for its PRF output on the check's
// salt, from the one tap. A passkey that returns no output leaves `prf` out, so the server answers
// NO_PRF.
export async function askLockedPasskey(
  client: ContractClient,
  binding: ChallengeFor,
): Promise<LockedTap> {
  const started = await startAssertion(client, binding);

  return {
    passkey: started.assertion,
    ...(started.prfOutput === undefined
      ? {}
      : { prf: { credentialID: started.assertion.id, output: started.prfOutput } }),
  };
}
