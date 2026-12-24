import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createLockKeyPair } from './cipher/create-lock-key-pair.ts';
import { sealLockKey } from './cipher/test-utils/seal-lock-key.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { openTapKey } from './open-tap-key.ts';

// One lock, whose key only the desk's passkey opens. The phone's passkey holds no copy.
async function setupTest() {
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const pair = await createLockKeyPair();

  const copy = await createLockCopy(pair.privateKey, {
    material: new Uint8Array(32).fill(7),
    salt,
    credentialID: 'cred-desk',
    publicKey: pair.publicKey,
  });

  invariant(copy !== null);

  const tapKey = {
    salt,
    copies: [{ passkeyID: 'passkey-desk', copy }],
    opens: {
      keyID: 'lock-1',
      sealedKey: await sealLockKey(new Uint8Array(32).fill(251), pair.publicKey),
    },
  };

  return {
    tapKey,
    asked: {
      kind: 'asked' as const,
      options: {
        challenge: 'challenge-1',
        rpId: 'nixie.example',
        timeout: 300_000,
        allowCredentials: [],
        userVerification: 'required' as const,
      },
      passkeys: [
        { credentialID: 'cred-desk', passkeyID: 'passkey-desk' },
        { credentialID: 'cred-phone', passkeyID: 'passkey-phone' },
      ],
      tapKey,
    },
    answered: {
      kind: 'answered' as const,
      response: { id: 'cred-desk' },
      credentialID: 'cred-desk',
      derived: new Uint8Array(32).fill(7),
    },
  };
}

test('it opens the key of the lock with the copy of the passkey that answered', async () => {
  const ctx = await setupTest();
  const ended = await openTapKey(ctx.asked, ctx.answered);

  expect(ended).toStrictEqual({
    kind: 'opened',
    key: { keyID: 'lock-1', key: '-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_s' },
  });
});

test('it gives no key for an act that has nothing to do with locks', async () => {
  const ctx = await setupTest();
  const ended = await openTapKey({ ...ctx.asked, tapKey: undefined }, ctx.answered);

  expect(ended).toStrictEqual({ kind: 'none' });
});

test('it gives no key for an act that changes the lock and opens nothing', async () => {
  const ctx = await setupTest();

  const tapKey = { salt: ctx.tapKey.salt, copies: ctx.tapKey.copies };

  const ended = await openTapKey({ ...ctx.asked, tapKey }, ctx.answered);

  expect(ended).toStrictEqual({ kind: 'none' });
});

test('it says no-copy for a passkey that nixie holds no copy for', async () => {
  const ctx = await setupTest();
  const ended = await openTapKey(ctx.asked, { ...ctx.answered, credentialID: 'cred-phone' });

  expect(ended).toStrictEqual({ kind: 'closed', why: 'no-copy' });
});

test('it says no-key for a passkey that derived nothing', async () => {
  const ctx = await setupTest();
  const ended = await openTapKey(ctx.asked, { ...ctx.answered, derived: null });

  expect(ended).toStrictEqual({ kind: 'closed', why: 'no-key' });
});

test('it says bad-copy when the copy opens with another key', async () => {
  const ctx = await setupTest();

  const derived = new Uint8Array(32).fill(8);

  const ended = await openTapKey(ctx.asked, { ...ctx.answered, derived });

  expect(ended).toStrictEqual({ kind: 'closed', why: 'bad-copy' });
});

test('it says bad-copy when the private half does not open the sealed key', async () => {
  const ctx = await setupTest();

  const tapKey = { ...ctx.tapKey, opens: { keyID: 'lock-1', sealedKey: 'AAAA' } };

  const ended = await openTapKey({ ...ctx.asked, tapKey }, ctx.answered);

  expect(ended).toStrictEqual({ kind: 'closed', why: 'bad-copy' });
});
