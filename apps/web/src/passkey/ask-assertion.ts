import type { ContractOutputs } from '@heynixie/contract';
import { base64URLStringToBuffer, startAuthentication } from '@simplewebauthn/browser';
import type { StartedAssertion } from './types';

type Challenge = ContractOutputs['passkeys']['challenge'];

// Asks the browser for one assertion on a challenge that the caller read. A challenge with a PRF
// salt also asks for the passkey's PRF output on that salt, which the same tap returns. Given
// credential IDs, the browser offers only those passkeys, and with none every passkey of the site.
export async function askAssertion(
  challenge: Challenge,
  credentialIDs: readonly string[] = [],
): Promise<StartedAssertion> {
  const options = challenge.options;
  const salt = challenge.prfSalt;

  const response = await startAuthentication({
    optionsJSON: {
      challenge: options.challenge,
      rpId: options.rpId,
      userVerification: options.userVerification,
      timeout: options.timeout,
      allowCredentials: credentialIDs.map((id) => ({ id, type: 'public-key' })),
      ...(salt === undefined
        ? {}
        : { extensions: { prf: { eval: { first: base64URLStringToBuffer(salt) } } } }),
    },
  });

  const first = response.clientExtensionResults.prf?.results?.first;

  // The server reads no client extension result, so the assertion leaves them out.
  return {
    assertion: {
      id: response.id,
      rawId: response.rawId,
      type: response.type,
      clientExtensionResults: {},
      response: {
        clientDataJSON: response.response.clientDataJSON,
        authenticatorData: response.response.authenticatorData,
        signature: response.response.signature,
        ...(response.response.userHandle === undefined
          ? {}
          : { userHandle: response.response.userHandle }),
      },
      ...(response.authenticatorAttachment === undefined
        ? {}
        : { authenticatorAttachment: response.authenticatorAttachment }),
    },
    prfOutput: first === undefined ? undefined : toBase64URL(first),
    prfSalt: salt,
    lock: challenge.lock,
  };
}

function toBase64URL(source: ArrayBuffer | ArrayBufferView): string {
  const bytes = ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);

  return bytes.toBase64({ alphabet: 'base64url' });
}
