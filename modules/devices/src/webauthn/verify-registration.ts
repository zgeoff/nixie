import { verifyRegistrationResponse } from '@simplewebauthn/server';
import type { PasskeyAddress } from './parse-passkey-address.ts';
import type { Registration } from './registration-schema.ts';

export interface NewCredential {
  readonly credentialID: string;
  readonly publicKey: string;
  readonly counter: number;

  // Whether the passkey's own keeper copies it to other devices.
  readonly isSynced: boolean;
}

// The new passkey that a browser made for the challenge at this address with the person verified, or
// null for anything else.
export async function verifyRegistration(
  address: PasskeyAddress,
  challenge: string,
  registration: Registration,
): Promise<NewCredential | null> {
  try {
    const checked = await verifyRegistrationResponse({
      response: { ...registration, clientExtensionResults: {} },
      expectedChallenge: challenge,
      expectedOrigin: address.origin,
      expectedRPID: address.rpID,
      requireUserVerification: true,
    });

    if (!checked.verified) {
      return null;
    }

    const info = checked.registrationInfo;

    return {
      credentialID: info.credential.id,
      publicKey: info.credential.publicKey.toBase64({ alphabet: 'base64url', omitPadding: true }),
      counter: info.credential.counter,
      isSynced: info.credentialBackedUp,
    };
  } catch {
    // the library throws for each way that a response can fail
    return null;
  }
}
