import { expect, onTestFinished, test } from 'bun:test';
import { startAuthentication } from '@simplewebauthn/browser';
import { registerStubPasskeyPrompt } from './register-stub-passkey-prompt';

function setupTest() {
  return {
    // one tap that asks for a PRF output, as the page reads it
    tap: async () => {
      const assertion = await startAuthentication({
        optionsJSON: {
          challenge: 'Y2hhbGxlbmdl',
          rpId: 'localhost',
          userVerification: 'required',
          timeout: 1000,
          allowCredentials: [],
          extensions: { prf: { eval: { first: new Uint8Array(4) } } },
        },
      });

      const first = assertion.clientExtensionResults.prf?.results?.first;

      return {
        id: assertion.id,
        byte: first instanceof ArrayBuffer ? new Uint8Array(first).at(0) : undefined,
      };
    },
  };
}

test('it gives the page an assertion for each tap and counts the taps', async () => {
  const stub = registerStubPasskeyPrompt();

  const assertion = await startAuthentication({
    optionsJSON: {
      challenge: 'Y2hhbGxlbmdl',
      rpId: 'localhost',
      userVerification: 'required',
      timeout: 1000,
      allowCredentials: [],
    },
  });

  expect({ id: assertion.id, taps: stub.taps() }).toStrictEqual({
    id: 'stub-credential',
    taps: 1,
  });
});

test('it puts the browser credentials back after the test', () => {
  const original = navigator.credentials;

  registerStubPasskeyPrompt();

  onTestFinished(() => {
    expect(navigator.credentials).toBe(original);
  });

  expect(navigator.credentials).not.toBe(original);
});

test('it answers each tap from the next credential listed, with the same PRF output per credential', async () => {
  const ctx = setupTest();

  registerStubPasskeyPrompt(['cred-phone', 'cred-desk', 'cred-phone']);

  const taps = [await ctx.tap(), await ctx.tap(), await ctx.tap(), await ctx.tap()];

  expect(taps).toStrictEqual([
    { id: 'cred-phone', byte: 7 },
    { id: 'cred-desk', byte: 8 },
    { id: 'cred-phone', byte: 7 },
    { id: 'cred-phone', byte: 7 },
  ]);
});

test('it counts the credentials that each request allowed', async () => {
  const stub = registerStubPasskeyPrompt();

  await startAuthentication({
    optionsJSON: { challenge: 'Y2hhbGxlbmdl', rpId: 'localhost', allowCredentials: [] },
  });

  await startAuthentication({
    optionsJSON: {
      challenge: 'Y2hhbGxlbmdl',
      rpId: 'localhost',
      allowCredentials: [{ id: 'Y3JlZC1waG9uZQ', type: 'public-key' }],
    },
  });

  expect(stub.allowedCounts()).toStrictEqual([0, 1]);
});
