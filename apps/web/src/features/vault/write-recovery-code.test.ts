import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { createLockKeyPair } from './cipher/create-lock-key-pair.ts';
import { deriveWrapKey } from './cipher/derive-wrap-key.ts';
import { openLockCopy } from './cipher/open-lock-copy.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { parseRecoveryCode } from './parse-recovery-code.ts';
import { writeRecoveryCode } from './write-recovery-code.ts';

// Locks that the desk's passkey opens, on their third recovery code.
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

  const view = {
    salt,
    publicKey: pair.publicKey,
    publicKeyDigest: 'digest-1',
    copies: [{ passkeyID: 'passkey-desk', copy }],
    recoveryCopy: 'copy-of-the-third-code',
    recoveryVersion: 3,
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
    tapKey: { salt, copies: view.copies },
  };

  const stub = buildStubNixie({ 'vault.replace-recovery-copy': { recoveryVersion: 4 } });

  const listSent = () =>
    stub.calls.filter((call) => call.operation === 'vault.replace-recovery-copy');

  stub.updateAskedTap(asked);

  // nixie holds the copy that it got last
  stub.updateValueByInput('vault.read-lock', () => ({
    isSetUp: true,
    locked: 2,
    lock: {
      ...view,
      recoveryCopy: String(pickField(listSent().at(-1)?.input, 'recoveryCopy')),
      recoveryVersion: 4,
    },
  }));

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
      prompts: {
        tap: () => Promise.resolve(sheet.end),
        makePasskey: () => Promise.resolve({ kind: 'cancelled' } as const),
      },
    },
  };

  return {
    stub,
    pair,
    asked,
    sheet,
    listSent,
    replace: () => writeRecoveryCode(nixie, view, () => Promise.resolve()),

    // Opens the copy that nixie got, with a recovery code as you would type it.
    openSentCopy: async (text: string) => {
      const code = parseRecoveryCode(text);

      invariant(code !== null, 'the text is a recovery code');

      const codeKey = await deriveWrapKey(code, salt, 'recovery');

      const sent = pickField(listSent().at(0)?.input, 'recoveryCopy');

      return openLockCopy(String(sent), codeKey, 'recovery');
    },
  };
}

test('it replaces the recovery code with one that opens your locks', async () => {
  const ctx = await setupTest();
  const made = await ctx.replace();
  const opened = await ctx.openSentCopy(made.text);

  expect({ opened, sent: ctx.listSent() }).toStrictEqual({
    opened: ctx.pair.privateKey,
    sent: [
      {
        operation: 'vault.replace-recovery-copy',
        input: { publicKeyDigest: 'digest-1', replaces: 3, recoveryCopy: expect.any(String) },
        clientActionID: expect.any(String),
        tap: { evidence: { id: 'cred-desk' } },
      },
    ],
  });
});

test('it keeps the recovery code when you close the passkey sheet', async () => {
  const ctx = await setupTest();

  ctx.sheet.end = { kind: 'cancelled' };

  await expect(ctx.replace()).rejects.toMatchObject({
    name: 'LockStepError',
    message: 'You closed the passkey sheet, so nothing changed.',
  });

  expect(ctx.listSent()).toStrictEqual([]);
});

test('it asks for a copy first when no passkey opens your locks', async () => {
  const ctx = await setupTest();

  ctx.stub.updateAskedTap({ ...ctx.asked, tapKey: { ...ctx.asked.tapKey, copies: [] } });

  await expect(ctx.replace()).rejects.toMatchObject({
    name: 'LockStepError',
    message:
      'No passkey opens your locked secrets now, so give one a copy with the recovery code first.',
  });
});
