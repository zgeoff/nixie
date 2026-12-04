import { onTestFinished } from 'bun:test';

export interface StubPasskeyPrompt {
  // how many times the page asked the passkey for a tap
  readonly taps: () => number;
}

// happy-dom has no authenticator. The stub answers each request for an assertion with one tap that
// the person approved, so a test walks the page through a passkey prompt.
export function registerStubPasskeyPrompt(): StubPasskeyPrompt {
  const originalConstructor = Reflect.get(globalThis, 'PublicKeyCredential');
  const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'credentials');
  const taps = { count: 0 };

  Reflect.set(globalThis, 'PublicKeyCredential', () => null);

  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: {
      get: () => {
        taps.count += 1;

        return Promise.resolve(buildStubCredential());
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

  return { taps: () => taps.count };
}

function buildStubCredential() {
  const bytes = new TextEncoder().encode('tap');

  return {
    id: 'stub-credential',
    rawId: bytes.buffer,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      authenticatorData: bytes.buffer,
      clientDataJSON: bytes.buffer,
      signature: bytes.buffer,
    },
    getClientExtensionResults: () => ({}),
  };
}
