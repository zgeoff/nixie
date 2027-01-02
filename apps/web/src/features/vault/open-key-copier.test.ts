import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { writePasskeyAdd } from '../../system/passkeys/write-passkey-add.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { createLockKeyPair } from './cipher/create-lock-key-pair.ts';
import { deriveWrapKey } from './cipher/derive-wrap-key.ts';
import { openLockCopy } from './cipher/open-lock-copy.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { openKeyCopier } from './open-key-copier.ts';

// Locks that the desk's passkey opens, and a browser that adds a phone's passkey.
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

  const copies = [{ passkeyID: 'passkey-desk', copy }];

  const view = {
    salt,
    publicKey: pair.publicKey,
    publicKeyDigest: 'digest-1',
    copies,
    recoveryCopy: 'recovery-copy',
    recoveryVersion: 1,
    locked: 2,
  };

  const asked = {
    kind: 'asked' as const,
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [{ id: 'cred-desk', type: 'public-key' as const }],
      userVerification: 'required' as const,
    },
    passkeys: [{ credentialID: 'cred-desk', passkeyID: 'passkey-desk' }],
    tapKey: { salt, copies },
  };

  const stub = buildStubNixie({});

  stub.updateAskedTap(asked);
  stub.updateValue('vault.read-lock', { lock: view, isSetUp: true, locked: view.locked });

  // What the sheet of the passkey that allows it ends with, then the sheets that make the new one.
  const allowing: PromptEnd = {
    kind: 'answered',
    response: { id: 'cred-desk' },
    credentialID: 'cred-desk',
    derived: new Uint8Array(32).fill(7),
  };

  const making: PromptEnd[] = [];
  const prompts: string[] = [];

  const nixie = {
    ...stub.nixie,
    passkeys: {
      ...stub.nixie.passkeys,
      prompts: {
        tap: () => {
          prompts.push('tap');

          return Promise.resolve(allowing);
        },
        makePasskey: () => {
          prompts.push('make');

          return Promise.resolve(making.shift() ?? ({ kind: 'cancelled' } as const));
        },
      },
    },
  };

  return {
    stub,
    nixie,
    allowing,
    pair,
    view,
    asked,
    making,
    prompts,
    add: () =>
      writePasskeyAdd(nixie, {
        label: null,
        openKeyCopier,
        waitForPress: () => {
          prompts.push('press');

          return Promise.resolve('continue');
        },
      }),
  };
}

test('it gives a passkey added with a passkey that holds a copy its own copy, in the 2 prompts of an add', async () => {
  const ctx = await setupTest();

  ctx.making.push({
    kind: 'answered',
    response: { id: 'cred-phone' },
    credentialID: 'cred-phone',
    derived: new Uint8Array(32).fill(8),
  });

  await ctx.add();

  expect({ prompts: ctx.prompts, adds: ctx.stub.passkeyAdds }).toStrictEqual({
    prompts: ['tap', 'make'],
    adds: {
      begun: [{ by: { kind: 'tap', evidence: { id: 'cred-desk' } }, endsOthers: false }],
      finished: [
        {
          clientActionID: expect.any(String),
          response: { id: 'cred-phone' },
          label: null,
          keyCopy: {
            publicKeyDigest: 'digest-1',
            copy: expect.any(String),
          },
        },
      ],
    },
  });

  const copy = pickField(pickField(ctx.stub.passkeyAdds.finished.at(0), 'keyCopy'), 'copy');

  invariant(typeof copy === 'string');

  const key = await deriveWrapKey(new Uint8Array(32).fill(8), ctx.view.salt, 'copy');
  const opened = await openLockCopy(copy, key, 'cred-phone');

  expect(opened).toStrictEqual(ctx.pair.privateKey);
});

test('it reads the locks once the first prompt opened them, so a page that loaded earlier still gives the copy', async () => {
  const ctx = await setupTest();

  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 2,
    lock: { ...ctx.view, publicKeyDigest: 'digest-of-now' },
  });

  ctx.making.push({
    kind: 'answered',
    response: { id: 'cred-phone' },
    credentialID: 'cred-phone',
    derived: new Uint8Array(32).fill(8),
  });

  await ctx.add();

  expect(pickField(ctx.stub.passkeyAdds.finished.at(0), 'keyCopy')).toStrictEqual({
    publicKeyDigest: 'digest-of-now',
    copy: expect.any(String),
  });
});

test('it adds a passkey without a copy when the one that allows it holds none', async () => {
  const ctx = await setupTest();

  ctx.stub.updateAskedTap({ ...ctx.asked, tapKey: { ...ctx.asked.tapKey, copies: [] } });

  ctx.making.push({
    kind: 'answered',
    response: { id: 'cred-phone' },
    credentialID: 'cred-phone',
    derived: new Uint8Array(32).fill(8),
  });

  await ctx.add();

  expect(ctx.stub.passkeyAdds.finished).toStrictEqual([
    { clientActionID: expect.any(String), response: { id: 'cred-phone' }, label: null },
  ]);
});

test('it adds a passkey without a copy when the new one derives no key as it is made', async () => {
  const ctx = await setupTest();

  ctx.making.push({
    kind: 'answered',
    response: { id: 'cred-phone' },
    credentialID: 'cred-phone',
    derived: null,
  });

  await ctx.add();

  expect(ctx.stub.passkeyAdds.finished).toStrictEqual([
    { clientActionID: expect.any(String), response: { id: 'cred-phone' }, label: null },
  ]);
});

test('it adds a passkey without a copy when no locks are set up', async () => {
  const ctx = await setupTest();

  ctx.stub.updateAskedTap({ ...ctx.asked, tapKey: undefined });
  ctx.stub.updateValue('vault.read-lock', { lock: null, isSetUp: false, locked: 0 });

  ctx.making.push({
    kind: 'answered',
    response: { id: 'cred-phone' },
    credentialID: 'cred-phone',
    derived: new Uint8Array(32).fill(8),
  });

  await ctx.add();

  expect(ctx.stub.passkeyAdds.finished).toStrictEqual([
    { clientActionID: expect.any(String), response: { id: 'cred-phone' }, label: null },
  ]);
});

test('it opens the second sheet again after a press when the browser wants one', async () => {
  const ctx = await setupTest();

  ctx.making.push(
    { kind: 'needs-press' },
    {
      kind: 'answered',
      response: { id: 'cred-phone' },
      credentialID: 'cred-phone',
      derived: null,
    },
  );

  await ctx.add();

  expect(ctx.prompts).toStrictEqual(['tap', 'make', 'press', 'make']);
});

test('it adds nothing when you close the sheet of the new passkey', async () => {
  const ctx = await setupTest();

  ctx.making.push({ kind: 'cancelled' });

  await expect(ctx.add()).resolves.toStrictEqual({
    kind: 'not-added',
    sentence: 'No passkey was added.',
  });

  expect(ctx.stub.passkeyAdds.finished).toStrictEqual([]);
});

test('it opens no sheet when nixie holds no passkey that could allow another', async () => {
  const ctx = await setupTest();

  ctx.stub.updateAskedTap({ kind: 'no-passkey' });

  await expect(ctx.add()).resolves.toStrictEqual({ kind: 'needs-replace' });

  expect(ctx.prompts).toStrictEqual([]);
});

test('it makes no passkey when nixie holds as many as it takes', async () => {
  const ctx = await setupTest();

  ctx.stub.updateBegunPasskey({ kind: 'refused', why: 'too-many' });

  await expect(ctx.add()).resolves.toStrictEqual({ kind: 'needs-replace' });

  expect(ctx.prompts).toStrictEqual(['tap']);
});

test('it says why nixie refused the passkey that was made', async () => {
  const ctx = await setupTest();

  ctx.stub.updateAddedPasskey({ kind: 'refused', why: 'lapsed' });

  ctx.making.push({
    kind: 'answered',
    response: { id: 'cred-phone' },
    credentialID: 'cred-phone',
    derived: null,
  });

  await expect(ctx.add()).resolves.toStrictEqual({
    kind: 'not-added',
    sentence: 'That took too long, so nothing was added. Try again.',
  });
});

test('it makes no copy once it overwrote the key', async () => {
  const ctx = await setupTest();

  const made = {
    kind: 'answered' as const,
    response: { id: 'cred-phone' },
    credentialID: 'cred-phone',
    derived: new Uint8Array(32).fill(8),
  };

  const copier = await openKeyCopier(ctx.nixie, ctx.asked, ctx.allowing);

  invariant(copier !== null);

  copier.close();

  await expect(copier.createCopy(made)).resolves.toBeNull();
});
