import { expect, test } from 'bun:test';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import invariant from 'tiny-invariant';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { seedLockKey } from './seed-lock-key';
import { seedSealedEntry } from './seed-sealed-entry';
import { startTestVault } from './start-test-vault';

async function setupTest() {
  const api = await startTestVault();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const passkey = await seedPasskey(api.context, {
    caller: laptop.caller,
    origin: 'https://nixie.example.org',
  });

  const added = await api.vault.addEntry({
    label: 'forum login of the garden club',
    origins: ['https://forum.example.org'],
    username: null,
    password: 'plain-password-12',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  return { api, account: added.account, credentialID: passkey.authenticator.credentialID };
}

test('it seeds an entry that is locked and names the entry key it returns', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.api.vault.context, ctx.credentialID);

  const entryKeyID = await seedSealedEntry(ctx.api.vault.context, ctx.account);
  const row = await readEntryByAccount(ctx.api.writer.db, ctx.account);

  expect(row).toMatchObject({ is_locked: 1, entry_key_id: entryKeyID, version: 2 });
});

test('it names no entry key on an entry that was only added', async () => {
  const ctx = await setupTest();
  const row = await readEntryByAccount(ctx.api.writer.db, ctx.account);

  expect(row?.entry_key_id).toBeNull();
});
