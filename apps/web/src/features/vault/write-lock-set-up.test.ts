import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { deriveWrapKey } from './cipher/derive-wrap-key.ts';
import { openLockCopy } from './cipher/open-lock-copy.ts';
import { probeLockKeyPair } from './cipher/probe-lock-key-pair.ts';
import { parseRecoveryCode } from './parse-recovery-code.ts';
import { writeLockSetUp } from './write-lock-set-up.ts';

// A nixie with no lock yet, and a browser whose desk passkey derives a key.
function setupTest() {
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const stub = buildStubNixie({
    'vault.set-up-lock': { publicKeyDigest: 'digest-1', recoveryVersion: 1 },
  });

  stub.updateAskedTap({
    kind: 'asked',
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [{ id: 'cred-desk', type: 'public-key' }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: salt } } },
    },
    passkeys: [{ credentialID: 'cred-desk', passkeyID: 'passkey-desk' }],
    tapKey: { salt, copies: [] },
  });

  const sheet: { end: PromptEnd } = {
    end: {
      kind: 'answered',
      response: { id: 'cred-desk' },
      credentialID: 'cred-desk',
      derived: new Uint8Array(32).fill(7),
    },
  };

  const nixie = {
    ...stub.nixie,
    passkeys: {
      ...stub.nixie.passkeys,
      prompts: { ...stub.nixie.passkeys.prompts, tap: () => Promise.resolve(sheet.end) },
    },
  };

  const readSent = (field: string): string => {
    const value = pickField(stub.calls.at(0)?.input, field);

    invariant(typeof value === 'string');

    return value;
  };

  return {
    stub,
    salt,
    sheet,
    readSent,
    setUp: (passkeyID = 'passkey-desk') =>
      writeLockSetUp(nixie, passkeyID, () => Promise.resolve()),

    // Sets up the lock at a nixie that keeps the copies it is sent, as the real one does.
    setUpStored: async () => {
      const gate = stub.hold('vault.set-up-lock');
      const code = writeLockSetUp(nixie, 'passkey-desk', () => Promise.resolve());

      await waitFor(() => {
        expect(stub.calls).toHaveLength(1);
      });

      stub.updateValue('vault.read-lock', {
        isSetUp: true,
        locked: 0,
        lock: {
          salt,
          publicKey: readSent('publicKey'),
          publicKeyDigest: 'digest-1',
          copies: [{ passkeyID: 'passkey-desk', copy: readSent('copy') }],
          recoveryCopy: readSent('recoveryCopy'),
          recoveryVersion: 1,
          locked: 0,
        },
      });

      gate.resolve();

      const confirmed = await code;

      return confirmed.text;
    },
  };
}

test('it sends a copy that opens with what the passkey derived', async () => {
  const ctx = setupTest();

  await ctx.setUpStored();

  const key = await deriveWrapKey(new Uint8Array(32).fill(7), ctx.salt, 'copy');
  const opened = await openLockCopy(ctx.readSent('copy'), key, 'cred-desk');

  invariant(opened !== null);

  const isPair = await probeLockKeyPair(opened, ctx.readSent('publicKey'));

  expect(isPair).toBeTrue();
});

test('it returns a recovery code that opens the recovery copy it sent', async () => {
  const ctx = setupTest();

  const text = await ctx.setUpStored();

  const code = parseRecoveryCode(text);

  invariant(code !== null);

  const key = await deriveWrapKey(code, ctx.salt, 'recovery');
  const opened = await openLockCopy(ctx.readSent('recoveryCopy'), key, 'recovery');

  invariant(opened !== null);

  const isPair = await probeLockKeyPair(opened, ctx.readSent('publicKey'));

  expect(isPair).toBeTrue();
});

test('it sends neither what the passkey derived, nor the private half, nor the code', async () => {
  const ctx = setupTest();

  const text = await ctx.setUpStored();

  const code = parseRecoveryCode(text);

  const derived = new Uint8Array(32).fill(7);

  const key = await deriveWrapKey(derived, ctx.salt, 'copy');
  const privateKey = await openLockCopy(ctx.readSent('copy'), key, 'cred-desk');

  invariant(code !== null);
  invariant(privateKey !== null);

  const sent = ctx.stub.bodies.join('\n');

  const secrets = [derived, privateKey, code].flatMap((bytes) => [
    bytes.toHex(),
    bytes.toBase64({ omitPadding: true }),
    bytes.toBase64({ alphabet: 'base64url', omitPadding: true }),
    bytes.join(','),
  ]);

  expect(sent).toContain(ctx.readSent('copy'));

  expect(
    [...secrets, text, text.replaceAll(' ', '')].filter((secret) => sent.includes(secret)),
  ).toStrictEqual([]);
});

test('it sends the tap of the passkey with its one change', async () => {
  const ctx = setupTest();

  await ctx.setUpStored();

  expect(ctx.stub.calls).toStrictEqual([
    {
      operation: 'vault.set-up-lock',
      input: {
        publicKey: expect.any(String),
        passkeyID: 'passkey-desk',
        copy: expect.any(String),
        recoveryCopy: expect.any(String),
      },
      clientActionID: expect.any(String),
      tap: { evidence: { id: 'cred-desk' } },
    },

    // the page shows the recovery code only once nixie holds its copy
    { operation: 'vault.read-lock', input: {} },
  ]);
});

test('it changes nothing when the passkey derives no key in this browser', async () => {
  const ctx = setupTest();

  ctx.sheet.end = {
    kind: 'answered',
    response: { id: 'cred-desk' },
    credentialID: 'cred-desk',
    derived: null,
  };

  await expect(ctx.setUp()).rejects.toMatchObject({
    name: 'LockStepError',
    message: 'This passkey can’t open locked secrets in this browser. Use another passkey.',
  });

  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it changes nothing when you close the passkey sheet', async () => {
  const ctx = setupTest();

  ctx.sheet.end = { kind: 'cancelled' };

  await expect(ctx.setUp()).rejects.toMatchObject({
    name: 'LockStepError',
    message: 'You closed the passkey sheet, so nothing changed.',
  });

  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it changes nothing for a passkey of another address', async () => {
  const ctx = setupTest();

  await expect(ctx.setUp('passkey-old-address')).rejects.toMatchObject({
    name: 'LockStepError',
    message: 'That passkey belongs to another address, so nothing changed.',
  });

  expect(ctx.stub.calls).toStrictEqual([]);
});
