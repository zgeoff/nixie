import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { PromptEnd, TapOptions } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { createLockKeyPair } from './cipher/create-lock-key-pair.ts';
import { deriveWrapKey } from './cipher/derive-wrap-key.ts';
import { openLockCopy } from './cipher/open-lock-copy.ts';
import { createLockCopy } from './create-lock-copy.ts';
import type { LockOpener } from './types.ts';
import { writePasskeyCopy } from './write-passkey-copy.ts';

// Locks that the desk's passkey and the recovery code open, and a phone's passkey with no copy yet.
async function setupTest() {
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const pair = await createLockKeyPair();

  const copy = await createLockCopy(pair.privateKey, {
    material: new Uint8Array(32).fill(7),
    salt,
    credentialID: 'cred-desk',
    publicKey: pair.publicKey,
  });

  const recoveryCopy = await createLockCopy(pair.privateKey, {
    material: new Uint8Array(32).fill(5),
    salt,
    credentialID: null,
    publicKey: pair.publicKey,
  });

  invariant(copy !== null && recoveryCopy !== null);

  const copies = [{ passkeyID: 'passkey-desk', copy }];

  const view = {
    salt,
    publicKey: pair.publicKey,
    publicKeyDigest: 'digest-1',
    copies,
    recoveryCopy,
    recoveryVersion: 1,
    locked: 2,
  };

  const stub = buildStubNixie({ 'vault.add-lock-copy': { passkeyID: 'passkey-phone' } });

  stub.updateAskedTap({
    kind: 'asked',
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [
        { id: 'cred-desk', type: 'public-key' },
        { id: 'cred-phone', type: 'public-key' },
      ],
      userVerification: 'required',
    },
    passkeys: [
      { credentialID: 'cred-desk', passkeyID: 'passkey-desk' },
      { credentialID: 'cred-phone', passkeyID: 'passkey-phone' },
    ],
    tapKey: { salt, copies },
  });

  // How each passkey's sheet ends, by the credential that the sheet asks for.
  const ends = new Map<string, PromptEnd>([
    [
      'cred-desk',
      {
        kind: 'answered',
        response: { id: 'cred-desk' },
        credentialID: 'cred-desk',
        derived: new Uint8Array(32).fill(7),
      },
    ],
    [
      'cred-phone',
      {
        kind: 'answered',
        response: { id: 'cred-phone' },
        credentialID: 'cred-phone',
        derived: new Uint8Array(32).fill(8),
      },
    ],
  ]);

  const prompts: string[] = [];

  const nixie = {
    ...stub.nixie,
    passkeys: {
      ...stub.nixie.passkeys,
      prompts: {
        tap: (options: TapOptions) => {
          const asked = options.allowCredentials.map((credential) => credential.id).join(' ');

          prompts.push(asked);

          return Promise.resolve(ends.get(asked) ?? ({ kind: 'cancelled' } as const));
        },
        makePasskey: () => Promise.resolve({ kind: 'cancelled' } as const),
      },
    },
  };

  return {
    calls: stub.calls,
    pair,
    ends,
    prompts,
    write: (passkeyID: string, opener: LockOpener) =>
      writePasskeyCopy(nixie, { view, passkeyID, opener }, () => Promise.resolve()),

    // Opens the copy that nixie got, with the key that the phone's passkey derives.
    openSentCopy: async () => {
      const copyKey = await deriveWrapKey(new Uint8Array(32).fill(8), salt, 'copy');

      const sent = pickField(stub.calls.at(0)?.input, 'copy');

      return openLockCopy(String(sent), copyKey, 'cred-phone');
    },
  };
}

test.each([
  ['a passkey that holds one', { kind: 'passkey' }, ['cred-desk', 'cred-phone']],
  [
    'the recovery code',
    { kind: 'recovery-code', code: new Uint8Array(32).fill(5) },
    ['cred-phone'],
  ],
] as const)(
  'it gives a passkey a copy that opens your locks, with %s',
  async (_name, opener, prompts) => {
    const ctx = await setupTest();

    await ctx.write('passkey-phone', opener);

    const opened = await ctx.openSentCopy();

    expect({ opened, prompts: ctx.prompts, calls: ctx.calls }).toStrictEqual({
      opened: ctx.pair.privateKey,
      prompts: [...prompts],
      calls: [
        {
          operation: 'vault.add-lock-copy',
          input: {
            publicKeyDigest: 'digest-1',
            passkeyID: 'passkey-phone',
            copy: expect.any(String),
          },
          clientActionID: expect.any(String),
          tap: { evidence: { id: 'cred-phone' } },
        },
      ],
    });
  },
);

test('it sends nothing when you close the sheet of the passkey that gets the copy', async () => {
  const ctx = await setupTest();

  ctx.ends.set('cred-phone', { kind: 'cancelled' });

  await expect(ctx.write('passkey-phone', { kind: 'passkey' })).rejects.toMatchObject({
    name: 'LockStepError',
    message: 'You closed the passkey sheet, so nothing changed.',
  });

  expect(ctx.calls).toStrictEqual([]);
});

test('it sends nothing for a passkey that can’t derive a key in this browser', async () => {
  const ctx = await setupTest();

  ctx.ends.set('cred-phone', {
    kind: 'answered',
    response: { id: 'cred-phone' },
    credentialID: 'cred-phone',
    derived: null,
  });

  await expect(ctx.write('passkey-phone', { kind: 'passkey' })).rejects.toMatchObject({
    name: 'LockStepError',
    message: 'This passkey can’t open locked secrets in this browser. Use another passkey.',
  });

  expect(ctx.calls).toStrictEqual([]);
});

test('it opens no sheet for a passkey of another address', async () => {
  const ctx = await setupTest();

  await expect(ctx.write('passkey-elsewhere', { kind: 'passkey' })).rejects.toMatchObject({
    name: 'LockStepError',
    message: 'That passkey belongs to another address, so nothing changed.',
  });

  expect(ctx.prompts).toStrictEqual([]);
});
