import type { ContractClient, ContractInputs } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { askPasskey } from '../passkey/ask-passkey';

type ChallengeFor = ContractInputs['passkeys']['challenge']['for'];

type Assertion = NonNullable<ContractInputs['approvals']['answerProposal']['passkey']>;

// Sends a change with no assertion first, because most changes take no passkey, and asks the passkey
// only when the host answers PASSKEY_REQUIRED. The retry carries the same client action ID, which a
// refusal never stored.
export async function writeAfterPasskey<Result>(
  client: ContractClient,
  binding: ChallengeFor,
  write: (passkey: Assertion | undefined) => Promise<Result>,
): Promise<Result> {
  try {
    return await write(undefined);
  } catch (error) {
    if (error instanceof ORPCError && error.code === 'PASSKEY_REQUIRED') {
      const assertion = await askPasskey(client, binding);

      return write(assertion);
    }

    throw error;
  }
}
