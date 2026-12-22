import { expect, test } from 'bun:test';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { sweepVaultKeys } from '../seal/sweep-vault-keys';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { startTestVault } from '../test-utils';
import { writeEntryAdd } from './write-entry-add';
import { writeEntryUpdate } from './write-entry-update';

async function setupTest() {
  const api = await startTestVault();

  const added = await writeEntryAdd(api.vault.context, {
    label: 'forum login of the garden club',
    origins: ['https://forum.example.org'],
    username: null,
    password: 'first-password-12',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  return {
    api,
    account: added.account,
    context: api.vault.context,
    update: (password: string) =>
      writeEntryUpdate(api.vault.context, {
        account: added.account,
        group: undefined,
        password,
        guard: () => Promise.resolve(true),
      }),
    readKeyIDs: async () => {
      const rows = await readTestRecordKeyRows(api.writer);

      return rows.map((row) => row.key_id);
    },
    readSecretKeyID: async () => {
      const row = await readEntryByAccount(api.writer.db, added.account);

      invariant(row, 'the entry has a row');

      return row.secret_key_id;
    },
    blockRemoval: (keyID: string) =>
      sql`create trigger block_removal before delete on record_keys
        when old.key_id = ${sql.lit(keyID)}
        begin select raise(abort, 'the key store refuses the delete'); end`.execute(
        api.writer.keys,
      ),
    allowRemoval: () => sql`drop trigger block_removal`.execute(api.writer.keys),
  };
}

test('it removes the old secret key once the new one commits', async () => {
  const ctx = await setupTest();
  const oldKeyID = await ctx.readSecretKeyID();

  await ctx.update('second-password-34');

  const keyIDs = await ctx.readKeyIDs();

  expect(keyIDs).not.toContain(oldKeyID);
});

test('it removes the old key at the next start when a stop cut the removal short', async () => {
  const ctx = await setupTest();
  const oldKeyID = await ctx.readSecretKeyID();

  await ctx.blockRemoval(oldKeyID);

  const updated = ctx.update('second-password-34');

  await Promise.allSettled([updated]);

  await expect(updated).rejects.toThrow('the key store refuses the delete');

  const stranded = await ctx.readKeyIDs();

  await ctx.allowRemoval();

  const swept = await sweepVaultKeys(ctx.context);
  const after = await ctx.readKeyIDs();

  expect({ strandedHoldsOld: stranded.includes(oldKeyID), swept }).toStrictEqual({
    strandedHoldsOld: true,
    swept: [oldKeyID],
  });

  expect(after).not.toContain(oldKeyID);
});

test('it removes the new key of a write that is refused', async () => {
  const ctx = await setupTest();
  const before = await ctx.readKeyIDs();

  const result = await writeEntryUpdate(ctx.context, {
    account: ctx.account,
    group: undefined,
    password: 'second-password-34',
    guard: () => Promise.resolve(false),
  });

  const after = await ctx.readKeyIDs();

  expect({ result, keys: after }).toStrictEqual({
    result: { kind: 'refused' },
    keys: before,
  });
});
