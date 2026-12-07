import { expect, test } from 'bun:test';
import { LockCopyError } from '../lock/lock-copy-error';
import { store } from '../mocks/store';
import { vaultStore } from '../mocks/vault-store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { renderHook } from '../test-utils/render-hook';
import { seedSealedCheck } from '../test-utils/seed-sealed-check';
import { useNixieClient } from '../utils/use-nixie-client';
import { askLockedPasskey } from './ask-locked-passkey';

async function setupTest() {
  await createDeviceSession();

  const hook = renderHook(() => useNixieClient());

  return {
    ask: () =>
      askLockedPasskey(hook.result.current.client, {
        kind: 'locked_answer',
        op: 'resume',
        actionID: 'action-1',
      }),
  };
}

test('it returns the entry key and no PRF output for an entry sealed to the lock public key', async () => {
  const ctx = await setupTest();

  await seedSealedCheck({ target: 'action-1', holderID: 'stub-credential' });

  registerStubPasskeyPrompt();

  const tap = await ctx.ask();

  expect({ entryKey: tap.entryKey, hasPRF: 'prf' in tap }).toStrictEqual({
    entryKey: vaultStore.entries.all().at(0)?.entryKey ?? 'no entry key',
    hasPRF: false,
  });
});

test('it returns the PRF output and no entry key for an entry that is not sealed to the lock public key', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({});

  registerStubPasskeyPrompt();

  const tap = await ctx.ask();

  expect({ prf: tap.prf, hasEntryKey: 'entryKey' in tap }).toStrictEqual({
    prf: {
      credentialID: 'stub-credential',
      output: new Uint8Array(32).fill(7).toBase64({ alphabet: 'base64url' }),
    },
    hasEntryKey: false,
  });
});

test('it throws no_copy for a tap from a passkey that holds no lock copy', async () => {
  const ctx = await setupTest();

  await seedSealedCheck({ target: 'action-1', holderID: 'cred-desk' });

  registerStubPasskeyPrompt();

  expect(ctx.ask()).rejects.toMatchObject({ name: 'LockCopyError', reason: 'no_copy' });
});

test('it throws bad_copy for a tap whose PRF output does not open the lock copy of its passkey', async () => {
  const ctx = await setupTest();

  await seedSealedCheck({ target: 'action-1', holderID: 'cred-desk' });

  // the desk key is the second credential listed, so it returns 32 bytes of 8, and its copy is
  // wrapped under 32 bytes of 7
  registerStubPasskeyPrompt(['cred-phone', 'cred-desk']);

  await ctx.ask().catch((error: unknown) => error);

  expect(ctx.ask()).rejects.toStrictEqual(new LockCopyError('bad_copy'));
});
