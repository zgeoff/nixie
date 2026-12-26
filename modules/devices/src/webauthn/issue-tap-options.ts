import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { CHALLENGE_LIFETIME_MS } from '../constants.ts';
import type { TapOptions } from '../types.ts';

// The options for one tap of any of the passkeys, on a challenge of its own.
export async function issueTapOptions(
  rpID: string,
  credentialIDs: readonly string[],

  // What the passkey derives a key from, in base64url. Left out for a tap that no key goes with.
  salt?: string,
): Promise<TapOptions> {
  const generated = await generateAuthenticationOptions({ rpID });

  return {
    challenge: generated.challenge,
    rpId: rpID,
    timeout: CHALLENGE_LIFETIME_MS,
    allowCredentials: credentialIDs.map((id) => ({ id, type: 'public-key' })),
    userVerification: 'required',
    ...(salt === undefined ? {} : { extensions: { prf: { eval: { first: salt } } } }),
  };
}
