import type { ServiceContext } from '../service-context';
import type { ConnectionTables, ConsentSignIn, ReadConsentSignInInput } from '../types';
import { hashConsentState } from './hash-consent-state';

// Reads whether a consent would make a new connection, with no claim, so a refusal before the claim
// leaves the consent to use again. A request that a claim would not take reads as null. The hash is
// what a passkey tap binds to, so no tap holds the state.
export async function readConsentSignIn(
  context: Pick<ServiceContext, 'log' | 'now'>,
  input: ReadConsentSignInInput,
): Promise<ConsentSignIn | null> {
  const stateHash = hashConsentState(input.state);

  const request = await context.log.writer.db
    .$extendTables<ConnectionTables>()
    .selectFrom('consent_requests')
    .select(['connection_id', 'device_session_id', 'claimed_at', 'expires_at'])
    .where('state_hash', '=', stateHash)
    .executeTakeFirst();

  if (
    request === undefined ||
    request.device_session_id !== input.deviceSessionID ||
    request.claimed_at !== null ||
    request.expires_at <= context.now()
  ) {
    return null;
  }

  return { stateHash, isNew: request.connection_id === null };
}
