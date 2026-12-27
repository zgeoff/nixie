import { expect, test } from 'bun:test';
import { verifyAssertion } from '../webauthn/verify-assertion.ts';
import { verifyRegistration } from '../webauthn/verify-registration.ts';
import {
  createFixtureAuthenticator,
  createTestAuthenticator,
} from './create-test-authenticator.ts';

function setupTest() {
  return {
    address: { origin: 'https://nixie.example', rpID: 'nixie.example' },
    challenge: Buffer.from('a challenge of the garden').toString('base64url'),
  };
}

test('it refuses to sign a challenge for another site with the fixture passkey', async () => {
  const ctx = setupTest();

  const authenticator = await createFixtureAuthenticator();

  expect(() => authenticator.assert({ challenge: ctx.challenge, rpId: 'other.example' })).toThrow(
    'The test passkey belongs to nixie.example',
  );
});

test('it makes a passkey that the check of a registration takes', async () => {
  const ctx = setupTest();

  const authenticator = await createTestAuthenticator();

  const response = await authenticator.register(
    { challenge: ctx.challenge, rp: { id: ctx.address.rpID } },
    { isBackedUp: true, counter: 4 },
  );

  const result = await verifyRegistration(ctx.address, ctx.challenge, response);

  expect(result).toStrictEqual({
    credentialID: authenticator.credentialID,
    publicKey: expect.any(String),
    counter: 4,
    isSynced: true,
  });
});

test('it makes a passkey with no user verification, which the check refuses', async () => {
  const ctx = setupTest();

  const authenticator = await createTestAuthenticator();

  const response = await authenticator.register(
    { challenge: ctx.challenge, rp: { id: ctx.address.rpID } },
    { isUserVerified: false },
  );

  const result = await verifyRegistration(ctx.address, ctx.challenge, response);

  expect(result).toBeNull();
});

test('it signs a challenge that its own public key proves', async () => {
  const ctx = setupTest();

  const authenticator = await createTestAuthenticator();

  const response = await authenticator.register({
    challenge: ctx.challenge,
    rp: { id: ctx.address.rpID },
  });

  const made = await verifyRegistration(ctx.address, ctx.challenge, response);

  const signed = await authenticator.assert(
    { challenge: ctx.challenge, rpId: ctx.address.rpID },
    { counter: 7 },
  );

  const passkey = {
    credential_id: authenticator.credentialID,
    public_key: made?.publicKey ?? '',
    origin: ctx.address.origin,
    counter: 0,
  };

  const result = await verifyAssertion(passkey, ctx.challenge, signed);

  expect(result).toBe(7);
});
