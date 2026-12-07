import { expect, test } from 'bun:test';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { readLiveLockCopies } from '../lock/read-live-lock-copies';
import { readVaultLock } from '../lock/read-vault-lock';
import { seedLockKey } from './seed-lock-key';
import { startTestVault } from './start-test-vault';

async function setupTest() {
  const origin = 'https://nixie.example.org';

  const api = await startTestVault();
  const laptop = await createDeviceSession(api.context, 'laptop');
  const first = await seedPasskey(api.context, { caller: laptop.caller, origin });
  const second = await seedPasskey(api.context, { caller: laptop.caller, origin });

  return {
    api,
    first: first.authenticator.credentialID,
    second: second.authenticator.credentialID,
    readCopyHolders: async () => {
      const copies = await readLiveLockCopies(api.writer.db);

      return copies.map((copy) => copy.credential_id).toSorted();
    },
  };
}

test('it gives the vault the public key of the lock client it returns and a copy for the passkey', async () => {
  const ctx = await setupTest();
  const seeded = await seedLockKey(ctx.api.vault.context, ctx.first);
  const stored = await readVaultLock(ctx.api.writer.db);

  expect({ publicKey: stored?.publicKey, holders: await ctx.readCopyHolders() }).toStrictEqual({
    publicKey: seeded.lock.publicKey,
    holders: [ctx.first],
  });
});

test('#addCopy stores a copy for one more passkey', async () => {
  const ctx = await setupTest();
  const seeded = await seedLockKey(ctx.api.vault.context, ctx.first);

  await seeded.addCopy(ctx.second);

  const holders = await ctx.readCopyHolders();

  expect(holders).toStrictEqual([ctx.first, ctx.second].toSorted());
});

test('#wrapOf returns a PRF output that differs by credential', async () => {
  const ctx = await setupTest();
  const seeded = await seedLockKey(ctx.api.vault.context, ctx.first);

  expect(seeded.wrapOf(ctx.first).prfOutput).not.toBe(seeded.wrapOf(ctx.second).prfOutput);
});
