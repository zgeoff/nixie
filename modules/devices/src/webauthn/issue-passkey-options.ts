import { generateRegistrationOptions } from '@simplewebauthn/server';
import { CHALLENGE_LIFETIME_MS } from '../constants.ts';
import type { PasskeyOptions } from '../types.ts';

interface PasskeyAsk {
  readonly rpID: string;

  // One for every passkey, so an authenticator keeps one for nixie.
  readonly userID: Uint8Array<ArrayBuffer>;

  // The passkeys whose authenticators may make no other one.
  readonly excludedIDs: readonly string[];

  // What the new passkey derives a key from, in base64url. Left out while nothing needs one.
  readonly salt?: string;
}

// The options for one new passkey, on a challenge of its own. It takes one that finds itself and that
// checks the person, and asks for no word about its maker.
export async function issuePasskeyOptions(asked: PasskeyAsk): Promise<PasskeyOptions> {
  const name = 'nixie';

  const generated = await generateRegistrationOptions({
    rpName: name,
    rpID: asked.rpID,
    userName: name,
    userID: asked.userID,
  });

  return {
    challenge: generated.challenge,
    rp: { id: asked.rpID, name },
    user: { id: generated.user.id, name, displayName: name },
    pubKeyCredParams: generated.pubKeyCredParams.map((param) => ({
      alg: param.alg,
      type: 'public-key',
    })),
    timeout: CHALLENGE_LIFETIME_MS,
    excludeCredentials: asked.excludedIDs.map((id) => ({ id, type: 'public-key' })),
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    },
    attestation: 'none',
    extensions: { prf: asked.salt === undefined ? {} : { eval: { first: asked.salt } } },
  };
}
