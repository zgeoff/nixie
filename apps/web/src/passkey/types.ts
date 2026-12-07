import type { ContractInputs, ContractOutputs } from '@heynixie/contract';

type Assertion = NonNullable<ContractInputs['approvals']['answerProposal']['passkey']>;

type Challenge = ContractOutputs['passkeys']['challenge'];

export interface StartedAssertion {
  readonly assertion: Assertion;

  // the PRF output of this assertion as base64url, for a check that carries a PRF salt; undefined
  // when the passkey returned none
  readonly prfOutput: string | undefined;

  // the salt that the PRF output was asked on
  readonly prfSalt: Challenge['prfSalt'];

  // what the challenge carried of the vault's lock key pair, all of it ciphertext or public
  readonly lock: Challenge['lock'];
}
