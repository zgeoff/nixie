import type { ContractClient, ContractInputs, ContractOutputs } from '@heynixie/contract';
import { base64URLStringToBuffer, startAuthentication } from '@simplewebauthn/browser';

type ChallengeFor = ContractInputs['passkeys']['challenge']['for'];

type Assertion = NonNullable<ContractInputs['approvals']['answerProposal']['passkey']>;

type Challenge = ContractOutputs['passkeys']['challenge'];

export interface StartedAssertion {
  readonly assertion: Assertion;

  // the PRF output of this assertion as base64url, for a check that carries a PRF salt; undefined
  // when the passkey returned none
  readonly prfOutput: string | undefined;

  // the salt that the PRF output was asked on
  readonly prfSalt: Challenge['prfSalt'];

  // what the challenge carried of the vault's lock key pair, all of it ciphertext or public
  readonly lock: Challenge['lock'];
}

// Asks the browser for one assertion on the check. A check that comes with a PRF salt also asks for
// the passkey's PRF output on that salt, which the same tap returns. Given credential IDs, the
// browser offers only those passkeys, and with none it offers every passkey of the site.
export async function startAssertion(
  client: ContractClient,
  binding: ChallengeFor,
  credentialIDs: readonly string[] = [],
): Promise<StartedAssertion> {
  const challenge = await client.passkeys.challenge({ for: binding });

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
