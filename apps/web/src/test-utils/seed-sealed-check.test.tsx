import { expect, test } from 'bun:test';
import { store } from '../mocks/store';
import { vaultStore } from '../mocks/vault-store';
import { askLockedPasskey } from '../passkey/ask-locked-passkey';
import { useNixieClient } from '../utils/use-nixie-client';
import { createDeviceSession } from './create-device-session';
import { registerStubPasskeyPrompt } from './register-stub-passkey-prompt';
import { renderHook } from './render-hook';
import { seedSealedCheck } from './seed-sealed-check';

test('it seals an entry that a tap from the holder opens through a challenge for the target', async () => {
  await createDeviceSession();
  await seedSealedCheck({ target: 'action-1', holderID: 'stub-credential' });

  registerStubPasskeyPrompt();

  const hook = renderHook(() => useNixieClient());

  const tap = await askLockedPasskey(hook.result.current.client, {
    kind: 'locked_answer',
    op: 'resume',
    actionID: 'action-1',
  });

  expect({
    entryKey: tap.entryKey,
    holders: store.passkeyRows.all().map((row) => row.hasLockCopy),
  }).toStrictEqual({
    entryKey: vaultStore.entries.all().at(0)?.entryKey ?? 'no entry key',
    holders: [true],
  });
});
