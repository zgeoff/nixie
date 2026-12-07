import type { ContractClient, ContractInputs } from '@heynixie/contract';
import { askAssertion } from './ask-assertion';
import type { StartedAssertion } from './types';

type ChallengeFor = ContractInputs['passkeys']['challenge']['for'];

// Reads a challenge for the check and asks the browser for one assertion on it. Given credential
// IDs, the browser offers only those passkeys, and with none it offers every passkey of the site.
export async function startAssertion(
  client: ContractClient,
  binding: ChallengeFor,
  credentialIDs: readonly string[] = [],
): Promise<StartedAssertion> {
  const challenge = await client.passkeys.challenge({ for: binding });

  return askAssertion(challenge, credentialIDs);
}
