import { expect, test } from 'bun:test';
import { createHostPasskeyProcedures } from '@heynixie/api';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { readRecords, writeRecordsInTransaction } from '@heynixie/log/records';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { createRouterClient } from '@orpc/server';
import invariant from 'tiny-invariant';
import { vaultLockCopyAddedCodec } from '../record/vault-lock-copy-added-codec';
import { vaultLockKeySetCodec } from '../record/vault-lock-key-set-codec';
import { readSealedValue } from '../seal/read-sealed-value';
import { removeKeyRows } from '../seal/remove-key-rows';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { createTestLockClient, seedLockKey, startTestVault } from '../test-utils';
import { readLiveLockCopies } from './read-live-lock-copies';
import { removeLockCopy } from './remove-lock-copy';
import { writeEntrySeal } from './write-entry-seal';

async function setupTest() {
  const api = await startTestVault();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const passkey = await seedPasskey(api.context, {
    caller: laptop.caller,
    origin: 'https://nixie.example.org',
  });

  const added = await api.vault.addEntry({
    label: 'seed swap forum',
    origins: ['https://seeds.example.org'],
    username: 'robin@example.net',
    password: 'Hn4-plain-password-52',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  return {
    api,
    caller: laptop.caller,
    origin: 'https://nixie.example.org',
    context: api.vault.context,
    account: added.account,
    credentialID: passkey.authenticator.credentialID,
    seal: (isAllowed = true) =>
      writeEntrySeal(api.vault.context, {
        account: added.account,
        guard: () => Promise.resolve(isAllowed),
      }),
    revokePasskey: () =>
      createRouterClient(createHostPasskeyProcedures(api.context)).revoke({
        passkeyID: passkey.passkeyID,
      }),
    readRow: async () => {
      const row = await readEntryByAccount(api.writer.db, added.account);

      invariant(row !== undefined, 'the entry exists');

      return row;
    },
    readKeyIDs: async () => {
      const rows = await readTestRecordKeyRows(api.writer);

      return rows.map((key) => key.key_id).toSorted();
    },
  };
}

test('it locks the entry and names a new secret key and an entry key', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.context, ctx.credentialID);

  const before = await ctx.readRow();
  const result = await ctx.seal();
  const after = await ctx.readRow();

  expect({
    result,
    isLocked: after.is_locked,
    version: after.version,
    isNewSecretKey: after.secret_key_id !== before.secret_key_id,
    entryKeyID: after.entry_key_id,
  }).toStrictEqual({
    result: { kind: 'locked', destroyedSequence: expect.any(Number) },
    isLocked: 1,
    version: before.version + 1,
    isNewSecretKey: true,
    entryKeyID: expect.stringMatching(/^[0-9a-f-]{36}$/u),
  });
});

test('it seals the entry key to the lock public key, so the lock private key opens the secret', async () => {
  const ctx = await setupTest();
  const seeded = await seedLockKey(ctx.context, ctx.credentialID);

  await ctx.seal();

  const row = await ctx.readRow();

  invariant(row.entry_key_id !== null, 'the entry names its entry key');

  const sealedKey = await readSealedValue(ctx.context.log, row.entry_key_id, 'entry_key');

  invariant(sealedKey !== null, 'the key store holds the sealed entry key');

  const entryKey = await seeded.lock.openEntryKey(sealedKey, seeded.lock.privateKey);

  const revealed = await ctx.api.vault.revealEntry({
    account: ctx.account,
    device: 'device-fern',
    keyAnswer: { credentialID: ctx.credentialID, entryKey },
  });

  expect(revealed).toMatchObject({ kind: 'revealed', password: 'Hn4-plain-password-52' });
});

test('it leaves no key store row that opens the secret without the entry key', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.context, ctx.credentialID);

  const before = await ctx.readRow();

  await ctx.seal();

  const after = await ctx.readRow();
  const keyIDs = await ctx.readKeyIDs();

  expect({
    oldKey: await readSealedValue(ctx.context.log, before.secret_key_id, 'secret'),
    plainRead: await readSealedValue(ctx.context.log, after.secret_key_id, 'secret'),
    hasOldKeyRow: keyIDs.includes(before.secret_key_id),
  }).toStrictEqual({ oldKey: null, plainRead: null, hasOldKeyRow: false });
});

test('it writes the record that makes a backup due, with the cause lock', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.context, ctx.credentialID);

  await ctx.seal();

  const records = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['vault.keys_destroyed'],
  });

  expect(records.map((record) => record.record.payload['cause'])).toStrictEqual(['lock']);
});

test('it answers no_lock_key and leaves the entry and the key store alone while the vault has no lock key pair', async () => {
  const ctx = await setupTest();

  const before = { row: await ctx.readRow(), keyIDs: await ctx.readKeyIDs() };

  const result = await ctx.seal();

  expect({ result, row: await ctx.readRow(), keyIDs: await ctx.readKeyIDs() }).toStrictEqual({
    result: { kind: 'no_lock_key' },
    ...before,
  });
});

test('it answers no_lock_key once the last passkey with a copy is revoked', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.context, ctx.credentialID);

  await ctx.revokePasskey();

  const result = await ctx.seal();

  expect(result).toStrictEqual({ kind: 'no_lock_key' });
});

test('it answers no_lock_key and leaves the entry unlocked when the key store holds no passkey copy any more, as after a restore of older data', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.context, ctx.credentialID);

  const copies = await readLiveLockCopies(ctx.api.writer.db);

  await removeKeyRows(
    ctx.context,
    copies.map((copy) => copy.key_id),
  );

  const result = await ctx.seal();
  const row = await ctx.readRow();

  expect({ result, isLocked: row.is_locked }).toStrictEqual({
    result: { kind: 'no_lock_key' },
    isLocked: 0,
  });
});

test('it commits nothing and removes the keys it wrote when the guard refuses', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.context, ctx.credentialID);

  const before = { row: await ctx.readRow(), keyIDs: await ctx.readKeyIDs() };

  const result = await ctx.seal(false);

  expect({ result, row: await ctx.readRow(), keyIDs: await ctx.readKeyIDs() }).toStrictEqual({
    result: { kind: 'refused' },
    ...before,
  });
});

test('it refuses a seal made for a lock key pair that a revoke and a new setup replaced, and leaves the entry unlocked and readable', async () => {
  const ctx = await setupTest();
  const other = await seedPasskey(ctx.api.context, { caller: ctx.caller, origin: ctx.origin });
  const next = await createTestLockClient();

  await seedLockKey(ctx.context, ctx.credentialID);

  const before = { row: await ctx.readRow(), keyIDs: await ctx.readKeyIDs() };
  const definitions = ctx.context.definitions();

  const copyKeyID = await writeSealedValue(ctx.context, 'lock_copy', 'the-other-passkeys-copy');

  // The guard runs at the start of the seal's own transaction, after the seal read the public key.
  // It writes what a revoke of the last copy and a first setup by another passkey commit.
  const result = await writeEntrySeal(ctx.context, {
    account: ctx.account,
    guard: async (tx) => {
      await removeLockCopy(ctx.context, tx, ctx.credentialID);

      await writeRecordsInTransaction(tx, ctx.context.log, [
        {
          kind: vaultLockKeySetCodec.kind,
          definitions,
          payload: vaultLockKeySetCodec.encode({
            publicKey: next.publicKey,
            recoveryKeyID: crypto.randomUUID(),
          }),
        },
        {
          kind: vaultLockCopyAddedCodec.kind,
          definitions,
          payload: vaultLockCopyAddedCodec.encode({
            credentialID: other.authenticator.credentialID,
            keyID: copyKeyID,
          }),
        },
      ]);

      return true;
    },
  });

  const row = await ctx.readRow();

  expect({
    result,
    isLocked: row.is_locked,
    secretKeyID: row.secret_key_id,
    entryKeyID: row.entry_key_id,
    secret: await readSealedValue(ctx.api.context.log, row.secret_key_id, 'secret'),
  }).toStrictEqual({
    result: { kind: 'changed' },
    isLocked: 0,
    secretKeyID: before.row.secret_key_id,
    entryKeyID: null,
    secret: 'Hn4-plain-password-52',
  });
});

test('it refuses an entry that is locked already', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.context, ctx.credentialID);

  await ctx.seal();

  const result = await ctx.seal();

  expect(result).toStrictEqual({ kind: 'already_locked' });
});
