import { expect, test } from 'bun:test';
import { pickTapOptions } from './pick-tap-options.ts';

function setupTest() {
  return {
    asked: {
      options: {
        challenge: 'challenge-1',
        rpId: 'nixie.example',
        timeout: 300_000,
        allowCredentials: [
          { id: 'cred-desk', type: 'public-key' as const },
          { id: 'cred-phone', type: 'public-key' as const },
        ],
        userVerification: 'required' as const,
        extensions: { prf: { eval: { first: 'c2FsdA' } } },
      },
      passkeys: [
        { credentialID: 'cred-desk', passkeyID: 'passkey-desk' },
        { credentialID: 'cred-phone', passkeyID: 'passkey-phone' },
        { credentialID: 'cred-old-address', passkeyID: 'passkey-old-address' },
      ],
    },
  };
}

test('it offers only the passkeys it was given, and keeps every other option', () => {
  const ctx = setupTest();

  expect(pickTapOptions(ctx.asked, ['passkey-phone'])).toStrictEqual({
    challenge: 'challenge-1',
    rpId: 'nixie.example',
    timeout: 300_000,
    allowCredentials: [{ id: 'cred-phone', type: 'public-key' }],
    userVerification: 'required',
    extensions: { prf: { eval: { first: 'c2FsdA' } } },
  });
});

test.each([
  { title: 'no passkey is given', passkeyIDs: [] },
  { title: 'nixie knows none of them', passkeyIDs: ['passkey-lost'] },
  { title: 'the options leave its credential out', passkeyIDs: ['passkey-old-address'] },
])('it returns null when $title', (row) => {
  const ctx = setupTest();

  expect(pickTapOptions(ctx.asked, row.passkeyIDs)).toBeNull();
});
