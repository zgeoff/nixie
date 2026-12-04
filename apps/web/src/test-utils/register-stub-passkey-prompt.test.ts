import { expect, onTestFinished, test } from 'bun:test';
import { startAuthentication } from '@simplewebauthn/browser';
import { registerStubPasskeyPrompt } from './register-stub-passkey-prompt';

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
