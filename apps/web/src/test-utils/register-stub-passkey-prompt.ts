import { onTestFinished } from 'bun:test';

export interface StubPasskeyPrompt {
  // how many times the page asked the passkey for a tap
  readonly taps: () => number;

  // how many credentials each request allowed, in order; 0 for a request that takes any passkey
  readonly allowedCounts: () => number[];
}

// happy-dom has no authenticator. The stub answers each request for an assertion with one tap that
// the person approved, so a test walks the page through a passkey prompt. Given credential IDs, each
// tap comes from the next one, and every tap past the list from the last.
export function registerStubPasskeyPrompt(
  credentialIDs: readonly [string, ...string[]] = ['stub-credential'],
): StubPasskeyPrompt {
  const originalConstructor = Reflect.get(globalThis, 'PublicKeyCredential');
  const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'credentials');
  const taps = { count: 0 };
  const allowedCounts: number[] = [];

  Reflect.set(globalThis, 'PublicKeyCredential', () => null);

  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: {
      get: (options: CredentialRequestOptions) => {
        const id = credentialIDs[taps.count] ?? credentialIDs.at(-1) ?? credentialIDs[0];

        taps.count += 1;

        allowedCounts.push(options.publicKey?.allowCredentials?.length ?? 0);

        return Promise.resolve(buildStubCredential(options, id, credentialIDs.indexOf(id)));
      },

      // a request to make a passkey gets one new credential, which returns no PRF output
      create: () => {
        const bytes = new TextEncoder().encode('made');

        return Promise.resolve({
          id: 'stub-new-credential',
          rawId: bytes.buffer,
          type: 'public-key',
          authenticatorAttachment: 'platform',
          response: { attestationObject: bytes.buffer, clientDataJSON: bytes.buffer },
          getClientExtensionResults: () => ({}),
        });
      },
    },
  });

  onTestFinished(() => {
    Reflect.set(globalThis, 'PublicKeyCredential', originalConstructor);

    if (originalDescriptor === undefined) {
      Reflect.deleteProperty(navigator, 'credentials');
    } else {
      Object.defineProperty(navigator, 'credentials', originalDescriptor);
    }
  });

  return { taps: () => taps.count, allowedCounts: () => [...allowedCounts] };
}

const firstOutputByte = 7;

// A request that carries a PRF input gets a PRF output back, as a passkey that supports it does.
// The output is 32 bytes of 7 for the first credential ID listed, of 8 for the next, and so on, so
// a credential returns the same output on each tap.
function buildStubCredential(options: CredentialRequestOptions, id: string, index: number) {
  const bytes = new TextEncoder().encode('tap');

  return {
    id,
    rawId: bytes.buffer,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      authenticatorData: bytes.buffer,
      clientDataJSON: bytes.buffer,
      signature: bytes.buffer,
    },
    getClientExtensionResults: () =>
      options.publicKey?.extensions?.prf?.eval === undefined
        ? {}
        : {
            prf: {
              results: { first: new Uint8Array(32).fill(firstOutputByte + index).buffer },
            },
          },
  };
}
