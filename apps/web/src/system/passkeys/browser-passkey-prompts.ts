import {
  base64URLStringToBuffer,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { runPrompt } from './run-prompt.ts';
import { toDerivedKey } from './to-derived-key.ts';
import type { PasskeyPrompts } from './types.ts';

// Each response leaves out what the browser says about its extensions, because what a passkey derives
// from the salt never leaves this browser.
export const browserPasskeyPrompts: PasskeyPrompts = {
  tap: (options) =>
    runPrompt(async () => {
      const answer = await startAuthentication({
        optionsJSON: { ...options, extensions: toExtensions(options.extensions?.prf.eval.first) },
      });

      const userHandle = answer.response.userHandle;

      return {
        kind: 'answered',
        credentialID: answer.id,
        derived: toDerivedKey(answer.clientExtensionResults.prf?.results?.first),
        response: {
          id: answer.id,
          rawId: answer.rawId,
          type: answer.type,
          clientExtensionResults: {},
          response: {
            clientDataJSON: answer.response.clientDataJSON,
            authenticatorData: answer.response.authenticatorData,
            signature: answer.response.signature,
            ...(userHandle === undefined ? {} : { userHandle }),
          },
        },
      };
    }),
  makePasskey: (options) =>
    runPrompt(async () => {
      const answer = await startRegistration({
        optionsJSON: {
          ...options,
          extensions: { prf: {}, ...toExtensions(options.extensions.prf.eval?.first) },
        },
      });

      return {
        kind: 'answered',
        credentialID: answer.id,
        derived: toDerivedKey(answer.clientExtensionResults.prf?.results?.first),
        response: {
          id: answer.id,
          rawId: answer.rawId,
          type: answer.type,
          clientExtensionResults: {},
          response: {
            clientDataJSON: answer.response.clientDataJSON,
            attestationObject: answer.response.attestationObject,
          },
        },
      };
    }),
};

function toExtensions(salt: string | undefined) {
  return salt === undefined ? {} : { prf: { eval: { first: base64URLStringToBuffer(salt) } } };
}
