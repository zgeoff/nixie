import { expect, test } from 'bun:test';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { vaultEntryAddedCodec } from '../record/vault-entry-added-codec';
import { startTestVault } from '../test-utils';
import { readDefaultGroup } from './read-default-group';

async function setupTest() {
  const api = await startTestVault();

  const context = api.vault.context;

  return {
    api,
    addEntry: async () => {
      const added = await api.vault.addEntry({
        label: 'forum login of the garden club',
        origins: ['https://forum.example.org'],
        username: null,
        password: 'plain-password-12',
        group: undefined,
        isAssistantOwned: false,
        guard: () => Promise.resolve(true),
      });

      invariant(added.kind === 'added', 'the seeded entry is added');

      return added;
    },
    writeAddedRecord: (account: string, groupID: string) =>
      withWriteTransaction(context.log.writer, (tx) =>
        writeRecordsInTransaction(tx, context.log, [
          {
            kind: vaultEntryAddedCodec.kind,
            definitions: context.definitions(),
            payload: vaultEntryAddedCodec.encode({
              entryID: crypto.randomUUID(),
              account,
              kind: 'password',
              groupID,
              isAssistantOwned: false,
              origins: [],
              username: null,
              labelKeyID: crypto.randomUUID(),
              secretKeyID: crypto.randomUUID(),
            }),
          },
        ]),
      ),
  };
}

test('it refuses an added entry whose account another entry already holds', async () => {
  const ctx = await setupTest();
  const first = await ctx.addEntry();
  const group = await readDefaultGroup(ctx.api.writer.db);

  invariant(group !== undefined, 'the default group exists');

  const second = ctx.writeAddedRecord(first.account, group.group_id);

  await Promise.allSettled([second]);

  expect(second).rejects.toThrow();

  const entries = await ctx.api.vault.readEntries();

  expect(entries.map((entry) => entry.account)).toStrictEqual([first.account]);
});
