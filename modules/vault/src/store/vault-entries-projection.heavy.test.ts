import { expect, test } from 'bun:test';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import {
  runProjectionRebuild,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { writeEntryLock } from '../lock/write-entry-lock';
import { vaultEntryAddedCodec } from '../record/vault-entry-added-codec';
import { startTestVault } from '../test-utils';
import { readDefaultGroup } from './read-default-group';
import { readEntryByAccount } from './read-entry-by-account';

async function setupTest() {
  const api = await startTestVault();

  const context = api.vault.context;

  return {
    api,
    lock: async (account: string) => {
      const laptop = await createDeviceSession(api.context, 'laptop');
      const passkey = await seedPasskey(api.context, { caller: laptop.caller });

      return writeEntryLock(api.vault.context, {
        account,
        prf: {
          credentialID: passkey.authenticator.credentialID,
          output: crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: 'base64url' }),
        },
        guard: () => Promise.resolve(true),
      });
    },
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

test('it holds an entry added as pending, and turns it ready with the ready record only', async () => {
  const ctx = await setupTest();

  const added = await ctx.api.vault.addEntry({
    label: 'garden forum',
    origins: ['https://forum.example.org'],
    username: null,
    password: 'plain-password-12',
    group: undefined,
    isAssistantOwned: true,
    state: 'pending',
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  const pending = await ctx.api.vault.readEntryFacts(added.account);
  const first = await ctx.api.vault.readyEntry(added.account);
  const again = await ctx.api.vault.readyEntry(added.account);
  const ready = await ctx.api.vault.readEntryFacts(added.account);

  expect([pending?.state, first, again, ready?.state]).toStrictEqual([
    'pending',
    true,
    false,
    'ready',
  ]);
});

test('it adds an entry whose record names no state as ready', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();
  const facts = await ctx.api.vault.readEntryFacts(added.account);

  expect(facts?.state).toBe('ready');
});

test('it keeps an entry locked, at its new version and secret key, after a projection rebuild', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();

  await ctx.lock(added.account);

  const before = await readEntryByAccount(ctx.api.writer.db, added.account);

  await runProjectionRebuild(ctx.api.context.log);

  const after = await readEntryByAccount(ctx.api.writer.db, added.account);

  expect({
    isLocked: after?.is_locked,
    version: after?.version,
    keyID: after?.secret_key_id,
  }).toStrictEqual({ isLocked: 1, version: 2, keyID: before?.secret_key_id });
});

test('it keeps a forgotten entry unlocked, with no secret to open, after a projection rebuild', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();

  await ctx.lock(added.account);
  await ctx.api.vault.forgetEntry(added.account, () => Promise.resolve(true));

  await runProjectionRebuild(ctx.api.context.log);

  const after = await readEntryByAccount(ctx.api.writer.db, added.account);

  expect({ state: after?.state, isLocked: after?.is_locked }).toStrictEqual({
    state: 'forgotten',
    isLocked: 0,
  });
});
