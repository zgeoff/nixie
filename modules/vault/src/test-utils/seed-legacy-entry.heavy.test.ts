import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { openEntryKey } from '../lock/open-entry-key';
import { readWrappers } from '../lock/read-wrappers';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { seedLegacyEntry } from './seed-legacy-entry';
import { startTestVault } from './start-test-vault';

async function setupTest() {
  const api = await startTestVault();

  const added = await api.vault.addEntry({
    label: 'rowing club login',
    origins: ['https://rowing.example.org'],
    username: 'kit@example.net',
    password: 'Tb9-plain-password-63',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  return {
    api,
    account: added.account,
    readRow: async () => {
      const row = await readEntryByAccount(api.writer.db, added.account);

      invariant(row !== undefined, 'the entry exists');

      return row;
    },
  };
}

test('it locks the entry with a wrapper for each credential and no sealed entry key', async () => {
  const ctx = await setupTest();

  await seedLegacyEntry(ctx.api.vault.context, ctx.account, ['credential-one', 'credential-two']);

  const row = await ctx.readRow();
  const wrappers = await readWrappers(ctx.api.writer.db, row.entry_id);

  expect({
    isLocked: row.is_locked,
    entryKeyID: row.entry_key_id,
    credentials: wrappers.map((wrapper) => wrapper.credential_id).toSorted(),
  }).toStrictEqual({
    isLocked: 1,
    entryKeyID: null,
    credentials: ['credential-one', 'credential-two'],
  });
});

test('it returns the PRF output that opens the key of the entry for the credential', async () => {
  const ctx = await setupTest();
  const [prf] = await seedLegacyEntry(ctx.api.vault.context, ctx.account, ['credential-one']);

  invariant(prf !== undefined, 'the seeder returns the output of the credential');

  const row = await ctx.readRow();

  const opening = await openEntryKey(ctx.api.vault.context, row, {
    credentialID: 'credential-one',
    prf,
  });

  expect(opening.kind).toBe('opened');
});
