import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import type { PasskeyRow } from '../types.ts';
import type { Assertion } from './assertion-schema.ts';
import { parsePasskeyAddress } from './parse-passkey-address.ts';

type SignedBy = Pick<PasskeyRow, 'counter' | 'credential_id' | 'origin' | 'public_key'>;

// The authenticator's new count when the passkey signed the challenge at its own address with the
// person verified, or null for anything else.
export async function verifyAssertion(
  passkey: SignedBy,
  challenge: string,
  assertion: Assertion,
): Promise<number | null> {
  const address = parsePasskeyAddress(passkey.origin);

  if (address === null) {
    return null;
  }

  try {
    const checked = await verifyAuthenticationResponse({
      response: { ...assertion, clientExtensionResults: {} },
      expectedChallenge: challenge,
      expectedOrigin: address.origin,
      expectedRPID: address.rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credential_id,
        publicKey: Uint8Array.fromBase64(passkey.public_key, { alphabet: 'base64url' }),
        counter: passkey.counter,
      },
    });

    return checked.verified ? checked.authenticationInfo.newCounter : null;
  } catch {
    // the library throws for each way that a response can fail
    return null;
  }
}
