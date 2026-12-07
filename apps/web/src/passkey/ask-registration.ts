import type { ContractInputs, ContractOutputs } from '@heynixie/contract';
import { base64URLStringToBuffer, startRegistration } from '@simplewebauthn/browser';
import { toBase64URL } from './to-base64-url';

type RegistrationOptions = ContractOutputs['passkeys']['registrationOptions']['options'];

type Registration = ContractInputs['passkeys']['register']['response'];

export interface StartedRegistration {
  readonly registration: Registration;

  // the new passkey's PRF output on the salt as base64url; undefined when the prompt asked for none
  // or the passkey returned none while it was made
  readonly prfOutput: string | undefined;
}

// Runs the browser's prompt that makes one passkey from the options the host issued. Given a salt,
// the prompt also asks the new passkey for its PRF output on it, which some passkeys return only at
// a later tap.
export async function askRegistration(
  options: RegistrationOptions,
  prfSalt?: string,
): Promise<StartedRegistration> {
  const response = await startRegistration({
    optionsJSON: {
      ...options,

      // a passkey made with the PRF extension can later return the output that opens its lock copy
      extensions: {
        prf: prfSalt === undefined ? {} : { eval: { first: base64URLStringToBuffer(prfSalt) } },
      },
      excludeCredentials: options.excludeCredentials.map((credential) => ({
        id: credential.id,
        type: credential.type,
        ...(credential.transports === undefined ? {} : { transports: credential.transports }),
      })),
    },
  });

  const first = response.clientExtensionResults.prf?.results?.first;

  // The server reads no client extension result, and one holds the PRF output, so the registration
  // leaves them out.
  const inner = response.response;

  return {
    registration: {
      id: response.id,
      rawId: response.rawId,
      type: response.type,
      clientExtensionResults: {},
      response: {
        clientDataJSON: inner.clientDataJSON,
        attestationObject: inner.attestationObject,
        ...(inner.authenticatorData === undefined
          ? {}
          : { authenticatorData: inner.authenticatorData }),
        ...(inner.transports === undefined ? {} : { transports: inner.transports }),
        ...(inner.publicKeyAlgorithm === undefined
          ? {}
          : { publicKeyAlgorithm: inner.publicKeyAlgorithm }),
        ...(inner.publicKey === undefined ? {} : { publicKey: inner.publicKey }),
      },
      ...(response.authenticatorAttachment === undefined
        ? {}
        : { authenticatorAttachment: response.authenticatorAttachment }),
    },
    prfOutput: first === undefined ? undefined : toBase64URL(first),
  };
}
