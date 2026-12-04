import { expect, test } from 'bun:test';
import { buildTestClient, createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { runProjectionRebuild } from '@heynixie/log/records';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { startLineLog } from '@heynixie/logger';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { startTestVault } from '../test-utils';

type Client = ReturnType<typeof buildTestClient>;

type Binding = Parameters<Client['passkeys']['challenge']>[0]['for'];

type Assertion = NonNullable<Parameters<Client['vault']['forget']>[0]['passkey']>;

async function setupTest() {
  const origin = 'https://nixie.example.org';
  const password = 'Zk3-plain-password-77';
  const label = 'forum login of the garden club';

  const addFields = {
    kind: 'password' as const,
    label,
    origins: ['https://forum.example.org'],
    username: 'sam@example.net',
    secret: { password },
    isAssistantOwned: false,
  };

  // the lines the server's own logger writes, as main.ts starts it
  const lines: string[] = [];

  const lineLog = await startLineLog((line) => {
    lines.push(line);
  });

  const api = await startTestVault();

  api.defer(lineLog.stop);

  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token, origin);

  const passkey = await seedPasskey(api.context, { caller: laptop.caller, origin });

  const sign = async (binding: Binding) => {
    const issued = await client.passkeys.challenge({ for: binding });

    return passkey.authenticator.assert(issued.options, { origin });
  };

  return {
    api,
    client,
    sign,
    password,
    label,
    addFields,
    addEntry: async () =>
      client.vault.add({
        ...addFields,
        passkey: await sign({ kind: 'vault_write', request: { op: 'add', fields: addFields } }),
      }),
    reveal: async (account: string) =>
      client.vault.reveal({
        account,
        passkey: await sign({ kind: 'locked_answer', account, op: 'reveal' }),
      }),
    forget: async (account: string) =>
      client.vault.forget({
        account,
        passkey: await sign({ kind: 'vault_write', request: { op: 'forget', account } }),
      }),

    // where the text sits in the clear: each table of the database and of the key store whose cells
    // hold it, as text, as a BLOB decoded as UTF-8 or as the BLOB's raw bytes, and each log that
    // holds it, of the calls the API logger got and the lines the server's logger wrote
    readClearPlaces: async (text: string) => {
      const needle = new TextEncoder().encode(text);

      const places: string[] = [];

      for (const [store, db] of [
        ['database', api.writer.db],
        ['key store', api.writer.keys],
      ] as const) {
        const tables = await sql`
          select name from sqlite_master where type = 'table' and name not like 'sqlite_%'
        `.execute(db);

        const names = z.object({ name: z.string() }).array().parse(tables.rows);

        for (const table of names) {
          const rows = await sql`select * from ${sql.table(table.name)}`.execute(db);

          const cells = rows.rows.flatMap((row) =>
            Object.values(z.record(z.string(), z.unknown()).parse(row)),
          );

          const isFound = cells.some((cell) =>
            cell instanceof Uint8Array
              ? new TextDecoder().decode(cell).includes(text) || Buffer.from(cell).includes(needle)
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

    // each change of the vault, with a passkey assertion when one is given
    writes: {
      update: (account: string, assertion?: Assertion) =>
        client.vault.update({ account, group: 'nix', passkey: assertion }),
      forget: (account: string, assertion?: Assertion) =>
        client.vault.forget({ account, passkey: assertion }),
      'groups.add': (_account: string, assertion?: Assertion) =>
        client.vault.groups.add({ name: 'club', passkey: assertion }),
      'groups.remove': (_account: string, assertion?: Assertion) =>
        client.vault.groups.remove({ name: 'nix', passkey: assertion }),
      'groups.setDefault': (_account: string, assertion?: Assertion) =>
        client.vault.groups.setDefault({ name: 'nix', passkey: assertion }),
    },
    readVaultState: async () => {
      const listed = await client.vault.list({});
      const groups = await client.vault.groups.list({});

      return { entries: listed.entries, groups: groups.groups };
    },

    // an entry and a group put in place with no tap, so a tap's window covers none of the writes
    addWithoutTap: async () => {
      await api.vault.addGroup({ name: 'nix', guard: () => Promise.resolve(true) });

      const added = await api.vault.addEntry({
        label,
        origins: addFields.origins,
        username: addFields.username,
        password,
        group: undefined,
        isAssistantOwned: false,
        guard: () => Promise.resolve(true),
      });

      invariant(added.kind === 'added', 'the seeded entry is added');

      return added;
    },
    groupAdd: async (name: string) =>
      client.vault.groups.add({
        name,
        passkey: await sign({ kind: 'vault_write', request: { op: 'group_add', name } }),
      }),
    refusalOf: async (call: Promise<unknown>) => {
      try {
        return await call;
      } catch (error) {
        return error;
      }
    },
  };
}

test('it holds neither the password nor the label in the clear anywhere after an add', async () => {
  const ctx = await setupTest();

  await ctx.addEntry();

  expect({
    password: await ctx.readClearPlaces(ctx.password),
    label: await ctx.readClearPlaces(ctx.label),
  }).toStrictEqual({ password: [], label: [] });
});

test('it finds the username, which an entry keeps in the clear, in the entry table and its record', async () => {
  const ctx = await setupTest();

  await ctx.addEntry();

  const places = await ctx.readClearPlaces('sam@example.net');

  expect(places).toIncludeSameMembers([
    'database records',
    'database projection_changes',
    'database vault_entries',
  ]);
});

test('it keeps the label and the password of an entry in the key store and in no database table', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();
  const row = await readEntryByAccount(ctx.api.writer.db, added.account);
  const keys = await readTestRecordKeyRows(ctx.api.writer);

  const tables =
    await sql`select name from sqlite_master where name like 'vault_%' order by name`.execute(
      ctx.api.writer.db,
    );

  expect({
    keyStoreHoldsBoth: [row?.label_key_id, row?.secret_key_id].map((keyID) =>
      keys.some((key) => key.key_id === keyID),
    ),
    tables: tables.rows,
  }).toStrictEqual({
    keyStoreHoldsBoth: [true, true],
    tables: [
      { name: 'vault_entries' },
      { name: 'vault_entries_by_group' },
      { name: 'vault_groups' },
      { name: 'vault_key_marks' },
    ],
  });
});

test('it lists an added entry with its label and no password', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();
  const listed = await ctx.client.vault.list({});

  expect(listed).toStrictEqual({
    entries: [
      {
        account: added.account,
        kind: 'password',
        label: ctx.label,
        group: 'household',
        isLocked: false,
        isAssistantOwned: false,
        origins: ['https://forum.example.org'],
        username: 'sam@example.net',
        state: 'ready',
      },
    ],
  });
});

test('it reveals the password only after a fresh tap, even while the window is open', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();
  const withoutTap = await ctx.refusalOf(ctx.client.vault.reveal({ account: added.account }));
  const revealed = await ctx.reveal(added.account);

  expect({ withoutTap, revealed }).toMatchObject({
    withoutTap: { code: 'PASSKEY_REQUIRED' },
    revealed: { password: ctx.password },
  });
});

test('it refuses an add with no assertion, and adds nothing', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.refusalOf(ctx.client.vault.add(ctx.addFields));
  const listed = await ctx.client.vault.list({});

  expect({ outcome, entries: listed.entries }).toMatchObject({
    outcome: { code: 'PASSKEY_REQUIRED' },
    entries: [],
  });
});

test('it refuses an add whose assertion was bound to another request', async () => {
  const ctx = await setupTest();

  const assertion = await ctx.sign({
    kind: 'vault_write',
    request: {
      op: 'add',
      fields: { ...ctx.addFields, secret: { password: 'another-password-12' } },
    },
  });

  const outcome = await ctx.refusalOf(
    ctx.client.vault.add({ ...ctx.addFields, passkey: assertion }),
  );

  const listed = await ctx.client.vault.list({});

  expect({ outcome, entries: listed.entries }).toMatchObject({
    outcome: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
    entries: [],
  });
});

test('it refuses an assertion for a group change when it is used to forget an entry', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();

  const assertion = await ctx.sign({
    kind: 'vault_write',
    request: { op: 'group_add', name: 'nix' },
  });

  const outcome = await ctx.refusalOf(
    ctx.client.vault.forget({ account: added.account, passkey: assertion }),
  );

  expect(outcome).toMatchObject({ code: 'PASSKEY_FAILED', data: { reason: 'binding' } });
});

test('it refuses a card entry in its documented shape while the wallet is off', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.refusalOf(
    ctx.client.vault.add({
      kind: 'card',
      label: 'wallet',
      currency: 'AUD',
      secret: { number: '4111111111111111', expiry: '12/30', code: '123' },
      frameOrigins: [],
      monthlyBudget: '65.00',
    }),
  );

  expect(outcome).toMatchObject({ code: 'WALLET_OFF' });
});

test('it reveals [secret removed] after a forget, and keeps the entry forgotten after a rebuild', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();

  await ctx.forget(added.account);

  const revealed = await ctx.reveal(added.account);

  await runProjectionRebuild(ctx.api.context.log);

  const listed = await ctx.client.vault.list({});

  expect({ revealed, entries: listed.entries }).toMatchObject({
    revealed: { password: '[secret removed]' },
    entries: [{ account: added.account, state: 'forgotten', label: null }],
  });
});

test('it leaves no key of the entry in the key store after a forget', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();
  const row = await readEntryByAccount(ctx.api.writer.db, added.account);

  const entryKeyIDs = new Set([row?.label_key_id, row?.secret_key_id]);

  const countKeys = async () => {
    const keys = await readTestRecordKeyRows(ctx.api.writer);

    return keys.filter((key) => entryKeyIDs.has(key.key_id)).length;
  };

  const before = await countKeys();

  await ctx.forget(added.account);

  expect({ before, after: await countKeys() }).toStrictEqual({ before: 2, after: 0 });
});

test('it refuses to remove the default group, and a group that holds an entry', async () => {
  const ctx = await setupTest();

  await ctx.client.vault.groups.add({
    name: 'nix',
    passkey: await ctx.sign({ kind: 'vault_write', request: { op: 'group_add', name: 'nix' } }),
  });

  await ctx.client.vault.add({
    ...ctx.addFields,
    group: 'nix',
    passkey: await ctx.sign({
      kind: 'vault_write',
      request: { op: 'add', fields: { ...ctx.addFields, group: 'nix' } },
    }),
  });

  const removeDefault = await ctx.refusalOf(
    ctx.client.vault.groups.remove({
      name: 'household',
      passkey: await ctx.sign({
        kind: 'vault_write',
        request: { op: 'group_remove', name: 'household' },
      }),
    }),
  );

  const removeFull = await ctx.refusalOf(
    ctx.client.vault.groups.remove({
      name: 'nix',
      passkey: await ctx.sign({
        kind: 'vault_write',
        request: { op: 'group_remove', name: 'nix' },
      }),
    }),
  );

  expect({ removeDefault, removeFull }).toMatchObject({
    removeDefault: { code: 'GROUP_IS_DEFAULT' },
    removeFull: { code: 'GROUP_NOT_EMPTY' },
  });
});

test('it sets another group as the default, and then removes the old default', async () => {
  const ctx = await setupTest();

  await ctx.client.vault.groups.add({
    name: 'nix',
    passkey: await ctx.sign({ kind: 'vault_write', request: { op: 'group_add', name: 'nix' } }),
  });

  await ctx.client.vault.groups.setDefault({
    name: 'nix',
    passkey: await ctx.sign({
      kind: 'vault_write',
      request: { op: 'group_set_default', name: 'nix' },
    }),
  });

  await ctx.client.vault.groups.remove({
    name: 'household',
    passkey: await ctx.sign({
      kind: 'vault_write',
      request: { op: 'group_remove', name: 'household' },
    }),
  });

  const listed = await ctx.client.vault.groups.list({});

  expect(listed.groups).toMatchObject([{ name: 'nix', isDefault: true, entries: 0 }]);
});

test('it keeps the default group across a rebuild of the projection', async () => {
  const ctx = await setupTest();

  await runProjectionRebuild(ctx.api.context.log);

  const listed = await ctx.client.vault.groups.list({});

  expect(listed.groups).toMatchObject([{ name: 'household', isDefault: true }]);
});

test('it changes an entry group and its secret, and reveals the new secret', async () => {
  const ctx = await setupTest();

  await ctx.client.vault.groups.add({
    name: 'nix',
    passkey: await ctx.sign({ kind: 'vault_write', request: { op: 'group_add', name: 'nix' } }),
  });

  const added = await ctx.addEntry();

  const fields = {
    account: added.account,
    group: 'nix',
    secret: { password: 'fresh-password-31' },
  };

  await ctx.client.vault.update({
    ...fields,
    passkey: await ctx.sign({ kind: 'vault_write', request: { op: 'update', fields } }),
  });

  const listed = await ctx.client.vault.list({});
  const revealed = await ctx.reveal(added.account);

  expect({ entries: listed.entries, revealed }).toMatchObject({
    entries: [{ group: 'nix' }],
    revealed: { password: 'fresh-password-31' },
  });
});

test.each(['update', 'forget', 'groups.add', 'groups.remove', 'groups.setDefault'] as const)(
  'it refuses %s with no assertion, and changes nothing',
  async (write) => {
    const ctx = await setupTest();
    const added = await ctx.addWithoutTap();
    const before = await ctx.readVaultState();
    const outcome = await ctx.refusalOf(ctx.writes[write](added.account));
    const after = await ctx.readVaultState();

    expect({ outcome, after }).toMatchObject({
      outcome: { code: 'PASSKEY_REQUIRED' },
      after: before,
    });
  },
);

test.each(['update', 'forget', 'groups.add', 'groups.remove', 'groups.setDefault'] as const)(
  'it refuses %s with an assertion bound to another request, and changes nothing',
  async (write) => {
    const ctx = await setupTest();
    const added = await ctx.addWithoutTap();
    const before = await ctx.readVaultState();

    const assertion = await ctx.sign({
      kind: 'vault_write',
      request: { op: 'group_add', name: 'another-group' },
    });

    const outcome = await ctx.refusalOf(ctx.writes[write](added.account, assertion));
    const after = await ctx.readVaultState();

    expect({ outcome, after }).toMatchObject({
      outcome: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
      after: before,
    });
  },
);

test('it names each group by a short ID that the list returns and a rule can name', async () => {
  const ctx = await setupTest();
  const added = await ctx.groupAdd('nix');
  const listed = await ctx.client.vault.groups.list({});

  expect({
    added: added.shortID,
    listed: listed.groups.map((group) => group.shortID),
  }).toStrictEqual({
    added: expect.stringMatching(/^[0-9a-z]{10}$/u),
    listed: [expect.stringMatching(/^[0-9a-z]{10}$/u), added.shortID],
  });
});

test('it refuses a reveal challenge for a group change as another request', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();

  const assertion = await ctx.sign({
    kind: 'vault_write',
    request: { op: 'forget', account: added.account },
  });

  const outcome = await ctx.refusalOf(
    ctx.client.vault.reveal({ account: added.account, passkey: assertion }),
  );

  expect(outcome).toMatchObject({ code: 'PASSKEY_FAILED', data: { reason: 'binding' } });
});
