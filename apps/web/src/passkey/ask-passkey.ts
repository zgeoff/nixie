import type { ContractClient, ContractInputs } from '@heynixie/contract';
import { startAssertion } from './start-assertion';

type ChallengeFor = ContractInputs['passkeys']['challenge']['for'];

type Assertion = NonNullable<ContractInputs['approvals']['answerProposal']['passkey']>;

// Asks the passkey for an assertion bound to the one check it is for. The browser's prompt is the
// person's confirmation, and a prompt that is cancelled or refused rejects.
export async function askPasskey(
  client: ContractClient,
  binding: ChallengeFor,
): Promise<Assertion> {
  const started = await startAssertion(client, binding);

  return started.assertion;
}
