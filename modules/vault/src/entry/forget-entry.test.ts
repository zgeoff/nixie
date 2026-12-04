import { expect, test } from 'bun:test';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { startTestVault } from '../test-utils';

async function setupTest() {
  const api = await startTestVault();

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

  const row = await readEntryByAccount(api.writer.db, added.account);

  invariant(row !== undefined, 'the added entry has its row');

  return {
    api,
    account: added.account,
    entryID: row.entry_id,
    countEntryKeys: async () => {
      const keys = await readTestRecordKeyRows(api.writer);

      return keys.filter((key) => [row.label_key_id, row.secret_key_id].includes(key.key_id))
        .length;
    },
  };
}

test('it starts no forget when the guard refuses in the start transaction', async () => {
  const ctx = await setupTest();
  const result = await ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(false));
  const listed = await ctx.api.vault.readEntries();

  expect({ result, states: listed.map((entry) => entry.state) }).toStrictEqual({
    result: { kind: 'refused' },
    states: ['ready'],
  });
});

test('it keeps the keys of an entry while a fill holds it, through a retry of its forget', async () => {
  const ctx = await setupTest();

  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const binding = await ctx.api.registerVault(
    { backend: 'vault', entryID: ctx.entryID },
    { kind: 'static', label: 'vault entry', origins: ['https://forum.example.org'] },
  );

  const fill = ctx.api.store.fill(binding, async () => {
    entered.resolve();

    await gate.promise;
  });

  await entered.promise;

  const forget = ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(true));
  const retry = ctx.api.runner.retryStuck({ nowMs: Number.MAX_SAFE_INTEGER, stuckAfterMs: 0 });

  await waitFor(async () => {
    const listed = await ctx.api.vault.readEntries();

    expect(listed.map((entry) => entry.state)).toStrictEqual(['forgotten']);
  });

  const whileHeld = await ctx.countEntryKeys();

  gate.resolve();

  await Promise.all([fill, forget, retry]);

  expect({ whileHeld, after: await ctx.countEntryKeys() }).toStrictEqual({
    whileHeld: 2,
    after: 0,
  });
});
