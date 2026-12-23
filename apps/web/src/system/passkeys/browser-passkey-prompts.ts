import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { runPrompt } from './run-prompt.ts';
import type { PasskeyPrompts } from './types.ts';

// Each answer leaves out what the browser says about its extensions, which nixie doesn't read.
export const browserPasskeyPrompts: PasskeyPrompts = {
  tap: (options) =>
    runPrompt(async () => {
      const answer = await startAuthentication({ optionsJSON: options });

      const userHandle = answer.response.userHandle;

      return {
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
      };
    }),
  makePasskey: (options) =>
    runPrompt(async () => {
      const answer = await startRegistration({ optionsJSON: options });

      return {
        id: answer.id,
        rawId: answer.rawId,
        type: answer.type,
        clientExtensionResults: {},
        response: {
          clientDataJSON: answer.response.clientDataJSON,
          attestationObject: answer.response.attestationObject,
        },
      };
    }),
};
