import { expect, test } from 'bun:test';
import { deriveWrapKey } from '../lock/derive-wrap-key';
import { openEntryKey } from '../lock/open-entry-key';
import { openLockCopy } from '../lock/open-lock-copy';
import { probeLockKeyPair } from '../lock/probe-lock-key-pair';
import { store } from '../mocks/store';
import { vaultStore } from '../mocks/vault-store';
import { seedMockLock } from './seed-mock-lock';

async function setupTest() {
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const output = new Uint8Array(32).fill(7);
  const recoveryCode = new Uint8Array(32).fill(3);

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk key' });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Seed swap forum',
    group: 'default',
    origins: ['https://seeds.example.org'],
    password: 'pw-not-real-3',
  });

  const seeded = await seedMockLock({
    salt,
    holders: [{ credentialID: 'cred-desk', prfOutput: output.toBase64({ alphabet: 'base64url' }) }],
    recoveryCode,
  });

  return {
    seeded,
    readLockKey: () => vaultStore.lockKeys.all().at(0),
    openCopy: async () => {
      const key = await deriveWrapKey(output, salt, 'copy');

      return openLockCopy(vaultStore.lockCopies.all().at(0)?.wrapped ?? '', key, 'cred-desk');
    },
    openRecoveryCopy: async () => {
      const key = await deriveWrapKey(recoveryCode, salt, 'recovery');

      return openLockCopy(vaultStore.lockKeys.all().at(0)?.recoveryCopy ?? '', key, 'recovery');
    },
  };
}

test('it stores a copy that the holder opens to the private key of the stored public key', async () => {
  const ctx = await setupTest();
  const privateKey = await ctx.openCopy();

  const isPair = await probeLockKeyPair(
    privateKey ?? new Uint8Array(0),
    ctx.readLockKey()?.publicKey ?? '',
  );

  expect(isPair).toBe(true);
});

test('it stores a recovery copy that the recovery code opens to the same private key', async () => {
  const ctx = await setupTest();
  const fromCopy = await ctx.openCopy();
  const fromCode = await ctx.openRecoveryCopy();

  expect(fromCode).toStrictEqual(fromCopy);
});

test('it marks the listed passkey of each holder as holding a copy', async () => {
  await setupTest();

  expect(store.passkeyRows.all().map((row) => row.hasLockCopy)).toStrictEqual([true]);
});

test('#sealEntry locks the entry under a key that only the private key opens', async () => {
  const ctx = await setupTest();

  await ctx.seeded.sealEntry('acct-1');

  const entry = vaultStore.entries.all().at(0);

  const privateKey = await ctx.openCopy();
  const opened = await openEntryKey(entry?.sealedEntryKey ?? '', privateKey ?? new Uint8Array(0));

  expect({ isLocked: entry?.isLocked, opened }).toStrictEqual({
    isLocked: true,
    opened: entry?.entryKey ?? 'no entry key',
  });
});
