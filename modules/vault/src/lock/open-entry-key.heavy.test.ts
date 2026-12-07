import { expect, onTestFinished, test } from 'bun:test';
import { createHostPasskeyProcedures, readAllPasskeys } from '@heynixie/api';
import { buildTestClient, createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { readRecords } from '@heynixie/log/records';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { startLineLog } from '@heynixie/logger';
import { createRouterClient } from '@orpc/server';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { removeKeyRows } from '../seal/remove-key-rows';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { SeededLockKey } from '../test-utils';
import { seedLegacyEntry, seedLockKey, seedSealedEntry, startTestVault } from '../test-utils';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readVaultLock } from './read-vault-lock';
import { readWrappers } from './read-wrappers';

type Client = ReturnType<typeof buildTestClient>;

type Binding = Parameters<Client['passkeys']['challenge']>[0]['for'];

// The calls that open a locked entry, each driven the way the web client drives it: a challenge, a
// tap, the tapping passkey's lock copy from the challenge, and the entry key that copy opens.
async function setupTest() {
  const origin = 'https://nixie.example.org';
  const password = 'Wd6-plain-password-48';

  // the lines the server's own logger writes, as main.ts starts it
  const lines: string[] = [];

  const lineLog = await startLineLog((line) => {
    lines.push(line);
  });

  onTestFinished(lineLog.stop);

  const api = await startTestVault();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token, origin);

  const first = await seedPasskey(api.context, { caller: laptop.caller, origin });
  const second = await seedPasskey(api.context, { caller: laptop.caller, origin });

  type Passkey = typeof first;

  const added = await api.vault.addEntry({
    label: 'allotment society login',
    origins: ['https://allotment.example.org'],
    username: 'jo@example.net',
    password,
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  const account = added.account;

  const open = async (seeded: SeededLockKey, who: Passkey, binding: Binding) => {
    const issued = await client.passkeys.challenge({ for: binding });
    const passkey = await who.authenticator.assert(issued.options, { origin });

    const copy = issued.lock?.copies.find((held) => held.credentialID === passkey.id);

    invariant(
      issued.lock?.entryKey !== undefined && copy !== undefined,
      'the challenge has the sealed entry key and the passkey its copy',
    );

    const privateKey = await seeded.lock.openCopy(copy.wrapped, seeded.wrapOf(passkey.id));

    return {
      passkey,
      entryKey: await seeded.lock.openEntryKey(issued.lock.entryKey, privateKey),
    };
  };

  // a tap on an entry that is not sealed, with the PRF output on the entry's own salt
  const tapLegacy = async (who: Passkey, binding: Binding) => {
    const issued = await client.passkeys.challenge({ for: binding });
    const passkey = await who.authenticator.assert(issued.options, { origin });

    const output = new Bun.CryptoHasher('sha256')
      .update(`${passkey.id}:${issued.prfSalt ?? 'none'}`)
      .digest()
      .toBase64({ alphabet: 'base64url' });

    return { passkey, prf: { credentialID: passkey.id, output } };
  };

  const updateFields = { account, secret: { password: 'Wd6-other-password-49' } };

  const bindings = {
    reveal: { kind: 'locked_answer', account, op: 'reveal' },
    unlock: { kind: 'locked_answer', account, op: 'unlock' },
    update: { kind: 'locked_answer', account, op: 'update', fields: updateFields },
  } as const satisfies Record<string, Binding>;

  type Key = { readonly passkey: Awaited<ReturnType<typeof open>>['passkey'] } & {
    readonly entryKey?: string;
    readonly prf?: { readonly credentialID: string; readonly output: string };
  };

  const calls = {
    reveal: (key: Key) => client.vault.reveal({ account, ...key }),
    unlock: (key: Key) => client.vault.unlock({ account, ...key }),
    update: (key: Key) => client.vault.update({ ...updateFields, ...key }),
  };

  return {
    api,
    client,
    account,
    password,
    newPassword: updateFields.secret.password,
    first,
    second,
    bindings,
    calls,
    open,
    tapLegacy,

    // a lock key pair whose only copy the first passkey holds, and the entry sealed to it
    lockSealed: async () => {
      const seeded = await seedLockKey(api.vault.context, first.authenticator.credentialID);

      await seedSealedEntry(api.vault.context, account);

      return seeded;
    },

    // the entry locked the way it was before the lock key pair, for the first passkey alone
    lockLegacy: (holders: readonly Passkey[] = [first]) =>
      seedLegacyEntry(
        api.vault.context,
        account,
        holders.map((holder) => holder.authenticator.credentialID),
      ),
    readWrapperRows: async () => {
      const row = await readEntryByAccount(api.writer.db, account);

      invariant(row !== undefined, 'the entry exists');

      return readWrappers(api.writer.db, row.entry_id);
    },
    readRow: async () => {
      const row = await readEntryByAccount(api.writer.db, account);

      invariant(row !== undefined, 'the entry exists');

      return row;
    },
    readKeyIDs: async () => {
      const rows = await readTestRecordKeyRows(api.writer);

      return rows.map((key) => key.key_id).toSorted();
    },

    // every record of the log, the passkey check's audit records included
    readRecordKinds: async () => {
      const records = await readRecords(api.context.log, { afterSequence: 0 });

      return records.map((record) => record.record.kind);
    },

    // what a passed check writes on the passkey's row, and the windows that passed taps opened
    readPasskeyUse: async (who: Passkey) => {
      const rows = await readAllPasskeys(api.writer.db);

      const row = rows.find((candidate) => candidate.passkey_id === who.passkeyID);

      invariant(row !== undefined, 'the passkey exists');

      return {
        signCount: row.sign_count,
        lastUsedAt: row.last_used_at,
        openWindows: api.context.passkeys.windows.size,
      };
    },
    revoke: async (target: Passkey, by: Passkey) => {
      const issued = await client.passkeys.challenge({
        for: { kind: 'revoke', passkeyID: target.passkeyID },
      });

      return client.passkeys.revoke({
        clientActionID: crypto.randomUUID(),
        passkeyID: target.passkeyID,
        passkey: await by.authenticator.assert(issued.options, { origin }),
      });
    },
    hostRevoke: (target: Passkey) =>
      createRouterClient(createHostPasskeyProcedures(api.context)).revoke({
        passkeyID: target.passkeyID,
      }),

    // where the text sits in the clear: each table of the database and of the key store, each
    // record, and each log line of the API and of the server
    readClearPlaces: async (text: string) => {
      const places: string[] = [];

      for (const [store, db] of [
        ['database', api.writer.db],
        ['key store', api.writer.keys],
      ] as const) {
        const tables = await sql`
          select name from sqlite_master where type = 'table' and name not like 'sqlite_%'
        `.execute(db);

        for (const table of z.object({ name: z.string() }).array().parse(tables.rows)) {
          const rows = await sql`select * from ${sql.table(table.name)}`.execute(db);

          const cells = rows.rows.flatMap((row) =>
            Object.values(z.record(z.string(), z.unknown()).parse(row)),
          );

          const isFound = cells.some((cell) =>
            cell instanceof Uint8Array
              ? new TextDecoder().decode(cell).includes(text)
              : String(cell).includes(text),
          );

          if (isFound) {
            places.push(`${store} ${table.name}`);
          }
        }
      }

      if (api.logged.some((line) => line.includes(text))) {
        places.push('API logger');
      }

      if (lines.some((line) => line.includes(text))) {
        places.push('server log');
      }

      return places;
    },
    refusalOf: async (call: Promise<unknown>) => {
      try {
        return await call;
      } catch (error) {
        return error;
      }
    },
  };
}

test('#challenge returns the vault salt, the lock public key, each live copy and the sealed entry key for a sealed entry', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const issued = await ctx.client.passkeys.challenge({ for: ctx.bindings.reveal });
  const lock = await readVaultLock(ctx.api.writer.db);

  expect({ prfSalt: issued.prfSalt, lock: issued.lock }).toStrictEqual({
    prfSalt: lock?.salt,
    lock: {
      publicKey: seeded.lock.publicKey,
      copies: [
        {
          credentialID: ctx.first.authenticator.credentialID,
          wrapped: expect.stringMatching(/^[A-Za-z0-9_-]{64,4096}$/u),
        },
      ],
      entryKey: expect.stringMatching(/^[A-Za-z0-9_-]{512}$/u),
    },
  });
});

test('#challenge returns the salt of the entry and nothing of the lock key pair for an entry locked for its own passkeys', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy();

  const issued = await ctx.client.passkeys.challenge({ for: ctx.bindings.reveal });
  const lock = await readVaultLock(ctx.api.writer.db);

  expect({
    hasLock: 'lock' in issued,
    isVaultSalt: issued.prfSalt === lock?.salt,
    hasSalt: typeof issued.prfSalt === 'string',
  }).toStrictEqual({ hasLock: false, isVaultSalt: false, hasSalt: true });
});

test('#reveal opens a sealed entry with the entry key that the passkey with a copy opened', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.reveal);
  const revealed = await ctx.calls.reveal(key);

  expect(revealed).toStrictEqual({ password: ctx.password });
});

test('#reveal opens an entry for a second passkey that got its copy after the entry was sealed', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();

  await seeded.addCopy(ctx.second.authenticator.credentialID);

  const key = await ctx.open(seeded, ctx.second, ctx.bindings.reveal);
  const revealed = await ctx.calls.reveal(key);

  expect(revealed).toStrictEqual({ password: ctx.password });
});

test('#reveal keeps the entry key out of every table, record and log', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.reveal);

  await ctx.calls.reveal(key);

  const places = await ctx.readClearPlaces(key.entryKey);

  expect(places).toStrictEqual([]);
});

test.each(['reveal', 'unlock', 'update'] as const)(
  'it refuses a %s with KEY_MISMATCH for a key that does not open the sealed entry, and changes nothing',
  async (name) => {
    const ctx = await setupTest();
    const seeded = await ctx.lockSealed();
    const key = await ctx.open(seeded, ctx.first, ctx.bindings[name]);

    const wrongKey = new Uint8Array(32)
      .fill(77)
      .toBase64({ alphabet: 'base64url', omitPadding: true });

    const before = {
      row: await ctx.readRow(),
      keyIDs: await ctx.readKeyIDs(),
      kinds: await ctx.readRecordKinds(),
      passkey: await ctx.readPasskeyUse(ctx.first),
    };

    const refusal = await ctx.refusalOf(ctx.calls[name]({ ...key, entryKey: wrongKey }));

    expect({
      refusal,
      row: await ctx.readRow(),
      keyIDs: await ctx.readKeyIDs(),
      kinds: await ctx.readRecordKinds(),
      passkey: await ctx.readPasskeyUse(ctx.first),
    }).toMatchObject({ refusal: { code: 'KEY_MISMATCH' }, ...before });
  },
);

test('#reveal records the use of the passkey and opens its window once the entry key opened the entry', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.reveal);
  const kindsBefore = await ctx.readRecordKinds();

  await ctx.calls.reveal(key);

  const kinds = await ctx.readRecordKinds();
  const use = await ctx.readPasskeyUse(ctx.first);

  expect({ added: kinds.slice(kindsBefore.length), openWindows: use.openWindows }).toStrictEqual({
    added: ['passkey.used', 'vault.revealed'],
    openWindows: 1,
  });
});

test.each(['reveal', 'unlock', 'update'] as const)(
  'it refuses a %s with KEY_MISMATCH for text that is no entry key, once the tap passed',
  async (name) => {
    const ctx = await setupTest();
    const seeded = await ctx.lockSealed();
    const key = await ctx.open(seeded, ctx.first, ctx.bindings[name]);
    const refusal = await ctx.refusalOf(ctx.calls[name]({ ...key, entryKey: 'not a key' }));

    expect(refusal).toMatchObject({ code: 'KEY_MISMATCH' });
  },
);

test.each([
  ['padding at its end', (key: string) => `${key}=`],
  ['a space before it', (key: string) => ` ${key}`],
  ['a line break at its end', (key: string) => `${key}\n`],
  [
    'spare bits set in its last character',
    (key: string) => {
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

      return `${key.slice(0, -1)}${alphabet.charAt(alphabet.indexOf(key.slice(-1)) + 1)}`;
    },
  ],
] as const)(
  '#reveal refuses KEY_MISMATCH for the right entry key with %s',
  async (_title, change) => {
    const ctx = await setupTest();
    const seeded = await ctx.lockSealed();
    const key = await ctx.open(seeded, ctx.first, ctx.bindings.reveal);

    const refusal = await ctx.refusalOf(
      ctx.calls.reveal({ passkey: key.passkey, entryKey: change(key.entryKey) }),
    );

    expect(refusal).toMatchObject({ code: 'KEY_MISMATCH' });
  },
);

test.each([
  ['NOT_LOCKED', 'is not locked', () => Promise.resolve()],
  [
    'ACCOUNT_FORGOTTEN',
    'is forgotten',
    async (ctx: Awaited<ReturnType<typeof setupTest>>) => {
      await ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(true), true);
    },
  ],
] as const)(
  '#unlock refuses %s for an entry that %s, and records no use of the passkey',
  async (code, _title, arrange) => {
    const ctx = await setupTest();
    const tapped = await ctx.tapLegacy(ctx.first, ctx.bindings.unlock);

    await arrange(ctx);

    const before = {
      row: await ctx.readRow(),
      keyIDs: await ctx.readKeyIDs(),
      kinds: await ctx.readRecordKinds(),
      passkey: await ctx.readPasskeyUse(ctx.first),
    };

    const refusal = await ctx.refusalOf(ctx.calls.unlock(tapped));

    expect({
      refusal,
      row: await ctx.readRow(),
      keyIDs: await ctx.readKeyIDs(),
      kinds: await ctx.readRecordKinds(),
      passkey: await ctx.readPasskeyUse(ctx.first),
    }).toMatchObject({ refusal: { code }, ...before });
  },
);

test.each(['reveal', 'unlock'] as const)(
  'it refuses a %s with ACCOUNT_NOT_FOUND for an account that names no entry, and records no use of the passkey',
  async (name) => {
    const ctx = await setupTest();

    const account = 'allotment-shed-lock';

    const tapped = await ctx.tapLegacy(ctx.first, { kind: 'locked_answer', account, op: name });

    const before = {
      kinds: await ctx.readRecordKinds(),
      passkey: await ctx.readPasskeyUse(ctx.first),
    };

    const refusal = await ctx.refusalOf(ctx.client.vault[name]({ account, ...tapped }));

    expect({
      refusal,
      kinds: await ctx.readRecordKinds(),
      passkey: await ctx.readPasskeyUse(ctx.first),
    }).toMatchObject({ refusal: { code: 'ACCOUNT_NOT_FOUND' }, ...before });
  },
);

test('#reveal checks the binding of the tap before the form of the key, and refuses text that is no entry key under a tap for another call as a failed tap', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const other = await ctx.open(seeded, ctx.first, ctx.bindings.unlock);

  const refusal = await ctx.refusalOf(
    ctx.calls.reveal({ passkey: other.passkey, entryKey: 'not a key' }),
  );

  expect(refusal).toMatchObject({ code: 'PASSKEY_FAILED', data: { reason: 'binding' } });
});

test('#challenge returns no salt and nothing that opens its key for a forget of a sealed entry', async () => {
  const ctx = await setupTest();

  await ctx.lockSealed();

  const issued = await ctx.client.passkeys.challenge({
    for: { kind: 'locked_answer', account: ctx.account, op: 'forget' },
  });

  expect({ hasLock: 'lock' in issued, hasSalt: 'prfSalt' in issued }).toStrictEqual({
    hasLock: false,
    hasSalt: false,
  });
});

test('#reveal seals an entry locked for its own passkeys to the lock public key once a passkey with a lock copy opened it', async () => {
  const ctx = await setupTest();
  const seeded = await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy([ctx.first, ctx.second]);

  const before = await ctx.readRow();
  const wrappers = await ctx.readWrapperRows();
  const legacyTap = await ctx.tapLegacy(ctx.first, ctx.bindings.reveal);

  await ctx.calls.reveal(legacyTap);

  const row = await ctx.readRow();
  const keyIDs = await ctx.readKeyIDs();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.reveal);

  expect({
    isSealed: row.entry_key_id !== null,
    isLocked: row.is_locked,
    isSameSecretKey: row.secret_key_id === before.secret_key_id,
    wrappers: await ctx.readWrapperRows(),
    wrapperKeysHeld: wrappers.filter((wrapper) => keyIDs.includes(wrapper.key_id)),
    revealed: await ctx.calls.reveal(key),
  }).toStrictEqual({
    isSealed: true,
    isLocked: 1,
    isSameSecretKey: true,
    wrappers: [],
    wrapperKeysHeld: [],
    revealed: { password: ctx.password },
  });
});

test('#reveal lets a second passkey with a lock copy open an entry that the first moved onto the lock key pair, though it held no wrapper', async () => {
  const ctx = await setupTest();
  const seeded = await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await seeded.addCopy(ctx.second.authenticator.credentialID);
  await ctx.lockLegacy([ctx.first]);

  const legacyTap = await ctx.tapLegacy(ctx.first, ctx.bindings.reveal);

  await ctx.calls.reveal(legacyTap);

  const key = await ctx.open(seeded, ctx.second, ctx.bindings.reveal);
  const revealed = await ctx.calls.reveal(key);

  expect(revealed).toStrictEqual({ password: ctx.password });
});

test('#reveal keeps the version of an entry it moves onto the lock key pair, so an approval that named it still matches', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy();

  const before = await ctx.readRow();
  const legacyTap = await ctx.tapLegacy(ctx.first, ctx.bindings.reveal);

  await ctx.calls.reveal(legacyTap);

  const row = await ctx.readRow();

  expect({ isSealed: row.entry_key_id !== null, version: row.version }).toStrictEqual({
    isSealed: true,
    version: before.version,
  });
});

test('#reveal leaves an entry locked for its own passkeys as it was when the passkey that opened it holds no lock copy', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy([ctx.second]);

  const wrappers = await ctx.readWrapperRows();
  const legacyTap = await ctx.tapLegacy(ctx.second, ctx.bindings.reveal);
  const revealed = await ctx.calls.reveal(legacyTap);
  const row = await ctx.readRow();

  expect({
    revealed,
    entryKeyID: row.entry_key_id,
    wrappers: await ctx.readWrapperRows(),
  }).toStrictEqual({
    revealed: { password: ctx.password },
    entryKeyID: null,
    wrappers,
  });
});

test('#reveal leaves an entry locked for its own passkeys as it was when the key store holds no copy for the passkey that opened it, as after a restore of older data', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy();

  const copies = await readLiveLockCopies(ctx.api.writer.db);

  await removeKeyRows(
    ctx.api.vault.context,
    copies.map((copy) => copy.key_id),
  );

  const wrappers = await ctx.readWrapperRows();
  const legacyTap = await ctx.tapLegacy(ctx.first, ctx.bindings.reveal);
  const revealed = await ctx.calls.reveal(legacyTap);
  const row = await ctx.readRow();

  expect({
    revealed,
    entryKeyID: row.entry_key_id,
    wrappers: await ctx.readWrapperRows(),
  }).toStrictEqual({
    revealed: { password: ctx.password },
    entryKeyID: null,
    wrappers,
  });
});

test('#update seals an entry locked for its own passkeys to the lock public key, and the entry key then reveals the new secret', async () => {
  const ctx = await setupTest();
  const seeded = await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy();

  const legacyTap = await ctx.tapLegacy(ctx.first, ctx.bindings.update);

  await ctx.calls.update(legacyTap);

  const row = await ctx.readRow();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.reveal);

  expect({
    isSealed: row.entry_key_id !== null,
    wrappers: await ctx.readWrapperRows(),
    revealed: await ctx.calls.reveal(key),
  }).toStrictEqual({ isSealed: true, wrappers: [], revealed: { password: ctx.newPassword } });
});

test('#update saves the new secret, keeps every wrapper and leaves no key marked when the move onto the lock key pair fails, and the same passkey then reveals the new secret', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy();

  const wrappers = await ctx.readWrapperRows();
  const legacyTap = await ctx.tapLegacy(ctx.first, ctx.bindings.update);

  // the move removes the entry's wrappers, so a refused delete fails the move inside its transaction
  await sql`
    create trigger refuse_wrapper_delete before delete on locked_wrappers
    begin select raise(abort, 'the wrappers stay'); end
  `.execute(ctx.api.writer.db);

  await ctx.calls.update(legacyTap);

  const row = await ctx.readRow();
  const marks = await sql`select key_id from vault_key_marks`.execute(ctx.api.writer.db);
  const revealTap = await ctx.tapLegacy(ctx.first, ctx.bindings.reveal);

  expect({
    entryKeyID: row.entry_key_id,
    wrappers: await ctx.readWrapperRows(),
    marks: marks.rows,
    revealed: await ctx.calls.reveal(revealTap),
  }).toStrictEqual({
    entryKeyID: null,
    wrappers,
    marks: [],
    revealed: { password: ctx.newPassword },
  });
});

test('#unlock of an entry locked for its own passkeys moves nothing onto the lock key pair', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy();

  const legacyTap = await ctx.tapLegacy(ctx.first, ctx.bindings.unlock);

  await ctx.calls.unlock(legacyTap);

  const row = await ctx.readRow();

  expect({ isLocked: row.is_locked, entryKeyID: row.entry_key_id }).toStrictEqual({
    isLocked: 0,
    entryKeyID: null,
  });
});

test('it leaves no key marked and writes the record that makes a backup due when an entry moves onto the lock key pair', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy();

  const legacyTap = await ctx.tapLegacy(ctx.first, ctx.bindings.reveal);

  await ctx.calls.reveal(legacyTap);

  const marks = await sql`select key_id from vault_key_marks`.execute(ctx.api.writer.db);

  const destroyed = await readRecords(ctx.api.context.log, {
    afterSequence: 0,
    kinds: ['vault.keys_destroyed'],
  });

  expect({
    marks: marks.rows,
    causes: destroyed.map((record) => record.record.payload['cause']),
  }).toStrictEqual({ marks: [], causes: ['lock', 'copy_removed'] });
});

test.each([
  { title: 'a PRF output and no entry key', hasPRF: true, hasEntryKey: false },
  { title: 'both an entry key and a PRF output', hasPRF: true, hasEntryKey: true },
  { title: 'neither field', hasPRF: false, hasEntryKey: false },
])('#reveal refuses KEY_MISMATCH for a sealed entry asked with $title', async (row) => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.reveal);

  const refusal = await ctx.refusalOf(
    ctx.calls.reveal({
      passkey: key.passkey,
      ...(row.hasEntryKey ? { entryKey: key.entryKey } : {}),
      ...(row.hasPRF
        ? {
            prf: {
              credentialID: key.passkey.id,
              output: seeded.wrapOf(key.passkey.id).prfOutput,
            },
          }
        : {}),
    }),
  );

  expect(refusal).toMatchObject({ code: 'KEY_MISMATCH' });
});

test.each(['reveal', 'unlock', 'update'] as const)(
  'it refuses a %s with KEY_MISMATCH for an entry key on an entry locked for its own passkeys, and changes nothing',
  async (name) => {
    const ctx = await setupTest();

    await ctx.lockLegacy();

    const tapped = await ctx.tapLegacy(ctx.first, ctx.bindings[name]);

    const before = { row: await ctx.readRow(), keyIDs: await ctx.readKeyIDs() };

    const entryKey = new Uint8Array(32)
      .fill(12)
      .toBase64({ alphabet: 'base64url', omitPadding: true });

    const refusal = await ctx.refusalOf(ctx.calls[name]({ passkey: tapped.passkey, entryKey }));

    expect({ refusal, row: await ctx.readRow(), keyIDs: await ctx.readKeyIDs() }).toMatchObject({
      refusal: { code: 'KEY_MISMATCH' },
      ...before,
    });
  },
);

test('#reveal keeps NO_PRF for an entry locked for its own passkeys that is asked with neither field', async () => {
  const ctx = await setupTest();

  await ctx.lockLegacy();

  const tapped = await ctx.tapLegacy(ctx.first, ctx.bindings.reveal);
  const refusal = await ctx.refusalOf(ctx.calls.reveal({ passkey: tapped.passkey }));

  expect(refusal).toMatchObject({ code: 'NO_PRF' });
});

test('#reveal opens an entry locked for its own passkeys with the PRF output, as before the lock key pair', async () => {
  const ctx = await setupTest();

  await seedLockKey(ctx.api.vault.context, ctx.first.authenticator.credentialID);

  await ctx.lockLegacy();

  const tapped = await ctx.tapLegacy(ctx.first, ctx.bindings.reveal);
  const revealed = await ctx.calls.reveal(tapped);

  expect(revealed).toStrictEqual({ password: ctx.password });
});

test('#reveal checks the binding of the tap before the key, and refuses the right entry key under a tap for another call', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.reveal);
  const other = await ctx.open(seeded, ctx.first, ctx.bindings.unlock);
  const before = await ctx.readRecordKinds();

  const refusal = await ctx.refusalOf(
    ctx.calls.reveal({ passkey: other.passkey, entryKey: key.entryKey }),
  );

  expect({ refusal, kinds: await ctx.readRecordKinds() }).toMatchObject({
    refusal: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
    kinds: before,
  });
});

test('#unlock of a sealed entry destroys its sealed entry key, and the entry then reveals with no key', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const sealed = await ctx.readRow();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.unlock);

  await ctx.calls.unlock(key);

  const row = await ctx.readRow();
  const keyIDs = await ctx.readKeyIDs();
  const tapped = await ctx.tapLegacy(ctx.first, ctx.bindings.reveal);

  expect({
    isLocked: row.is_locked,
    entryKeyID: row.entry_key_id,
    oldKeysHeld: [sealed.entry_key_id, sealed.secret_key_id].filter(
      (keyID) => keyID !== null && keyIDs.includes(keyID),
    ),
    revealed: await ctx.calls.reveal({ passkey: tapped.passkey }),
  }).toStrictEqual({
    isLocked: 0,
    entryKeyID: null,
    oldKeysHeld: [],
    revealed: { password: ctx.password },
  });
});

test('#unlock of a sealed entry writes the record that makes a backup due and leaves no key marked', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.unlock);

  await ctx.calls.unlock(key);

  const destroyed = await readRecords(ctx.api.context.log, {
    afterSequence: 0,
    kinds: ['vault.keys_destroyed'],
  });

  const marks = await sql`select key_id from vault_key_marks`.execute(ctx.api.writer.db);

  expect({
    causes: destroyed.map((record) => record.record.payload['cause']),
    marks: marks.rows,
  }).toStrictEqual({ causes: ['lock', 'unlock'], marks: [] });
});

test('#unlock of the only sealed entry lets a revoke of the last lock copy go ahead', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const refusedWhileSealed = await ctx.refusalOf(ctx.revoke(ctx.first, ctx.second));
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.unlock);

  await ctx.calls.unlock(key);
  await ctx.revoke(ctx.first, ctx.second);

  const lock = await readVaultLock(ctx.api.writer.db);

  expect({ refusedWhileSealed, publicKey: lock?.publicKey }).toMatchObject({
    refusedWhileSealed: { code: 'PASSKEY_NEEDED' },
    publicKey: null,
  });
});

test('#forget of a sealed entry destroys its sealed entry key and clears its name on the entry', async () => {
  const ctx = await setupTest();

  await ctx.lockSealed();

  const sealed = await ctx.readRow();

  await ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(true), true);

  const row = await ctx.readRow();
  const keyIDs = await ctx.readKeyIDs();

  expect({
    state: row.state,
    entryKeyID: row.entry_key_id,
    isEntryKeyHeld: sealed.entry_key_id !== null && keyIDs.includes(sealed.entry_key_id),
  }).toStrictEqual({ state: 'forgotten', entryKeyID: null, isEntryKeyHeld: false });
});

test('#forget of the only sealed entry lets a revoke of the last lock copy through the host go ahead', async () => {
  const ctx = await setupTest();

  await ctx.lockSealed();
  await ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(true), true);
  await ctx.hostRevoke(ctx.first);

  const lock = await readVaultLock(ctx.api.writer.db);

  expect(lock?.publicKey).toBeNull();
});

test('#update seals a new secret under the entry key, which then reveals it, and keeps the sealed entry key', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.lockSealed();
  const sealed = await ctx.readRow();
  const updateKey = await ctx.open(seeded, ctx.first, ctx.bindings.update);

  await ctx.calls.update(updateKey);

  const row = await ctx.readRow();
  const key = await ctx.open(seeded, ctx.first, ctx.bindings.reveal);

  expect({
    isLocked: row.is_locked,
    isSameEntryKey: row.entry_key_id === sealed.entry_key_id,
    revealed: await ctx.calls.reveal(key),
  }).toStrictEqual({
    isLocked: 1,
    isSameEntryKey: true,
    revealed: { password: ctx.newPassword },
  });
});
