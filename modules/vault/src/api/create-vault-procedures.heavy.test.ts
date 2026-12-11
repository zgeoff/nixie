import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHostPasskeyProcedures } from '@heynixie/api';
import { buildTestClient, createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { readRecords, runProjectionRebuild, withWriteTransaction } from '@heynixie/log/records';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { startLineLog } from '@heynixie/logger';
import { createRouterClient } from '@orpc/server';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeVaultOffRevokeGuard } from '../lock/make-vault-off-revoke-guard';
import { readWrappers } from '../lock/read-wrappers';
import { readSealedValue } from '../seal/read-sealed-value';
import { writeKeyMark } from '../seal/write-key-mark';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { seedCardEntry, seedLegacyEntry, seedLockKey, startTestVault } from '../test-utils';

type Client = ReturnType<typeof buildTestClient>;

type Binding = Parameters<Client['passkeys']['challenge']>[0]['for'];

interface UpdateWrite {
  readonly account: string;
  readonly group: string;
  readonly isTapped: boolean;
}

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

  onTestFinished(lineLog.stop);

  const api = await startTestVault();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token, origin);

  const passkey = await seedPasskey(api.context, { caller: laptop.caller, origin });

  const sign = async (binding: Binding) => {
    const issued = await client.passkeys.challenge({ for: binding });

    return passkey.authenticator.assert(issued.options, { origin });
  };

  // The second passkey, and the calls on locked entries. An authenticator's PRF output depends on its
  // credential and the salt of the challenge, as a real one's does.
  const second = await seedPasskey(api.context, { caller: laptop.caller, origin });

  const first = passkey;

  const tap = async (who: typeof passkey, binding: Binding) => {
    const issued = await client.passkeys.challenge({ for: binding });
    const assertion = await who.authenticator.assert(issued.options, { origin });

    const output = new Bun.CryptoHasher('sha256')
      .update(`${assertion.id}:${issued.prfSalt ?? 'none'}`)
      .digest()
      .toBase64({ alphabet: 'base64url' });

    return { passkey: assertion, prf: { credentialID: assertion.id, output } };
  };

  const act = {
    // locks the entry for its own passkeys, the way an entry was locked before the lock key pair
    lock: (account: string, holders = [first]) =>
      seedLegacyEntry(
        api.vault.context,
        account,
        holders.map((holder) => holder.authenticator.credentialID),
      ),
    reveal: async (account: string, who = first) =>
      client.vault.reveal({
        account,
        ...(await tap(who, { kind: 'locked_answer', account, op: 'reveal' })),
      }),
    unlock: async (account: string, who = first) =>
      client.vault.unlock({
        account,
        ...(await tap(who, { kind: 'locked_answer', account, op: 'unlock' })),
      }),
    update: async (account: string, newPassword: string, who = first) => {
      const fields = { account, secret: { password: newPassword } };

      return client.vault.update({
        ...fields,
        ...(await tap(who, { kind: 'locked_answer', account, op: 'update', fields })),
      });
    },
    forget: async (account: string, who = first) => {
      const tapped = await tap(who, { kind: 'locked_answer', account, op: 'forget' });

      return client.vault.forget({ account, passkey: tapped.passkey });
    },
  };

  const cardSecret = { number: '4929111122223333', expiry: '12/31', code: '58173' };

  const cardFields = {
    kind: 'card' as const,
    label: 'travel card of the garden club',
    secret: cardSecret,
  };

  return {
    api,
    client,
    sign,
    card: {
      secret: cardSecret,

      // switches the vault's card entries on, as the wallet does
      bind: () => {
        api.vault.bindCards(true);
      },
      add: () => client.vault.add(cardFields),
    },
    password,
    label,
    addFields,
    locked: {
      first,
      second,
      tap,
      act,

      // each way an entry is locked: sealed to the lock public key, or for its own passkeys
      lockAs: {
        sealed: async (account: string) => {
          await seedLockKey(api.vault.context, first.authenticator.credentialID);

          await client.vault.lock({ account });
        },
        legacy: (account: string) => act.lock(account),
      },
      addEntry: async () => {
        const added = await api.vault.addEntry({
          label,
          origins: addFields.origins,
          username: addFields.username,
          password,
          group: undefined,
          isAssistantOwned: false,
          guard: () => Promise.resolve(true),
        });

        invariant(added.kind === 'added', 'the entry is added');

        return added.account;
      },
      revealPassword: async (account: string, who = first) => {
        const revealed = await act.reveal(account, who);

        return 'password' in revealed ? revealed.password : revealed.number;
      },
      readMarkIDs: async () => {
        const rows = await sql`select key_id from vault_key_marks`.execute(api.writer.db);

        return z
          .object({ key_id: z.string() })
          .array()
          .parse(rows.rows)
          .map((row) => row.key_id);
      },
      hostRevoke: (target: typeof first) =>
        createRouterClient(createHostPasskeyProcedures(api.context)).revoke({
          passkeyID: target.passkeyID,
        }),
      revoke: async (target: typeof first, by: typeof first) => {
        const tapped = await tap(by, { kind: 'revoke', passkeyID: target.passkeyID });

        return client.passkeys.revoke({
          clientActionID: crypto.randomUUID(),
          passkeyID: target.passkeyID,
          passkey: tapped.passkey,
        });
      },
      readRow: (account: string) => readEntryByAccount(api.writer.db, account),
      readKeyIDs: async () => {
        const rows = await readTestRecordKeyRows(api.writer);

        return rows.map((key) => key.key_id);
      },
      readWrapperRows: async (account: string) => {
        const row = await readEntryByAccount(api.writer.db, account);

        invariant(row, 'the entry exists');

        return readWrappers(api.writer.db, row.entry_id);
      },
    },

    addShortEntry: () => client.vault.add({ ...addFields, secret: { password: 'e' } }),
    addEntry: () => client.vault.add(addFields),

    // a tap for a forget of a spare entry, which opens the passkey window for a later write
    openWindow: async () => {
      const spare = await client.vault.add({ ...addFields, label: 'spare login' });

      await client.vault.forget({
        account: spare.account,
        passkey: await sign({
          kind: 'vault_write',
          request: { op: 'forget', account: spare.account },
        }),
      });
    },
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
      update: (account: string) => client.vault.update({ account, group: 'nix' }),
      'groups.add': () => client.vault.groups.add({ name: 'club' }),
      'groups.remove': () => client.vault.groups.remove({ name: 'nix' }),
      'groups.setDefault': () => client.vault.groups.setDefault({ name: 'nix' }),
    },
    readVaultState: async () => {
      const listed = await client.vault.list();
      const groups = await client.vault.groups.list();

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
    readGroupOf: async (account: string) => {
      const listed = await client.vault.list();

      return listed.entries.find((entry) => entry.account === account)?.group;
    },
    groupAdd: (name: string) => client.vault.groups.add({ name }),

    // the write of an update, as the procedure runs it once its passkey check has passed
    writeUpdate: (request: UpdateWrite) =>
      api.vault.updateEntry({
        account: request.account,
        group: request.group,
        password: undefined,
        isTapped: request.isTapped,
        guard: () => Promise.resolve(true),
      }),

    // puts allow rules in force that each name the groups they cover, by short ID
    writeAllowRules: async (rules: Readonly<Record<string, readonly string[]>>) => {
      const root = join(api.dataDir, 'definitions');

      await mkdir(join(root, 'rules'), { recursive: true });
      await writeFile(join(root, 'nixie.yaml'), 'format: 3\n');
      await writeFile(join(root, 'persona.md'), '# Persona\n');

      await writeFile(
        join(root, 'rules', 'vault.yaml'),
        Object.entries(rules)
          .flatMap(([id, groups]) => [
            `${id}:`,
            '  outcome: allow',
            '  tools: [account.sign_in]',
            `  vaultGroups: [${groups.join(', ')}]`,
          ])
          .join('\n'),
      );

      await runSeed({
        tasks: buildTestTaskSeed(),
        log: api.context.log,
        source: createPathSource({ directory: root }),
        buildPolicy: () => ({ rules: [], tools: [] }),
      });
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
      { name: 'vault_lock' },
      { name: 'vault_lock_copies' },
    ],
  });
});

test('it lists an added entry with its label and no password', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();
  const listed = await ctx.client.vault.list();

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
        isGuarded: true,
      },
    ],
    backup: null,
  });
});

test('it saves a 1-character password, says nixie cannot redact it, and lists the warning', async () => {
  const ctx = await setupTest();
  const added = await ctx.addShortEntry();
  const listed = await ctx.client.vault.list();

  const warning = "its password is shorter than 8 characters, so nixie can't redact it";

  expect({
    added,
    listed: listed.entries.map((entry) => ({ isGuarded: entry.isGuarded, text: entry.warning })),
  }).toStrictEqual({
    added: { account: added.account, isGuarded: false, warning },
    listed: [{ isGuarded: false, text: warning }],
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

test('it adds a password entry with no passkey answer', async () => {
  const ctx = await setupTest();

  await ctx.client.vault.add(ctx.addFields);

  const listed = await ctx.client.vault.list();

  expect(listed.entries).toMatchObject([{ label: ctx.label, state: 'ready' }]);
});

test('it refuses an assertion for an update when it is used to forget an entry', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();

  const assertion = await ctx.sign({
    kind: 'vault_write',
    request: { op: 'update', fields: { account: added.account, group: 'household' } },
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
      secret: { number: '4111111111111111', expiry: '12/30', code: '123' },
    }),
  );

  expect(outcome).toMatchObject({ code: 'WALLET_OFF' });
});

test('it lists a card entry by its kind and label while the wallet is off', async () => {
  const ctx = await setupTest();
  const account = await seedCardEntry(ctx.api.vault.context);
  const listed = await ctx.client.vault.list();

  expect(listed.entries).toStrictEqual([
    {
      account,
      kind: 'card',
      label: 'travel card',
      group: 'household',
      isLocked: false,
      isAssistantOwned: false,
      origins: [],
      username: null,
      state: 'ready',
    },
  ]);
});

test.each([
  ['reveal', (client: Client, account: string) => client.vault.reveal({ account })],
  [
    'update',
    (client: Client, account: string) => client.vault.update({ account, group: 'household' }),
  ],
  ['forget', (client: Client, account: string) => client.vault.forget({ account })],
  ['lock', (client: Client, account: string) => client.vault.lock({ account })],
  ['unlock', (client: Client, account: string) => client.vault.unlock({ account })],
])(
  'it refuses %s on a card entry with FEATURE_OFF while the wallet is off',
  async (_name, call) => {
    const ctx = await setupTest();
    const account = await seedCardEntry(ctx.api.vault.context);
    const outcome = await ctx.refusalOf(call(ctx.client, account));

    expect(outcome).toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'wallet' } });
  },
);

test('it reveals [secret removed] after a forget, and keeps the entry forgotten after a rebuild', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();

  await ctx.forget(added.account);

  const revealed = await ctx.reveal(added.account);

  await runProjectionRebuild(ctx.api.context.log);

  const listed = await ctx.client.vault.list();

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

  await ctx.client.vault.groups.add({ name: 'nix' });
  await ctx.client.vault.add({ ...ctx.addFields, group: 'nix' });

  const removeDefault = await ctx.refusalOf(ctx.client.vault.groups.remove({ name: 'household' }));
  const removeFull = await ctx.refusalOf(ctx.client.vault.groups.remove({ name: 'nix' }));

  expect({ removeDefault, removeFull }).toMatchObject({
    removeDefault: { code: 'GROUP_IS_DEFAULT' },
    removeFull: { code: 'GROUP_NOT_EMPTY' },
  });
});

test('it sets another group as the default, and then removes the old default', async () => {
  const ctx = await setupTest();

  await ctx.client.vault.groups.add({ name: 'nix' });
  await ctx.client.vault.groups.setDefault({ name: 'nix' });
  await ctx.client.vault.groups.remove({ name: 'household' });

  const listed = await ctx.client.vault.groups.list();

  expect(listed.groups).toMatchObject([{ name: 'nix', isDefault: true, entries: 0 }]);
});

test('it keeps the default group across a rebuild of the projection', async () => {
  const ctx = await setupTest();

  await runProjectionRebuild(ctx.api.context.log);

  const listed = await ctx.client.vault.groups.list();

  expect(listed.groups).toMatchObject([{ name: 'household', isDefault: true }]);
});

test('it changes an entry group and its secret, and reveals the new secret', async () => {
  const ctx = await setupTest();

  await ctx.client.vault.groups.add({ name: 'nix' });

  const added = await ctx.addEntry();

  await ctx.client.vault.update({
    account: added.account,
    group: 'nix',
    secret: { password: 'fresh-password-31' },
  });

  const listed = await ctx.client.vault.list();
  const revealed = await ctx.reveal(added.account);

  expect({ entries: listed.entries, revealed }).toMatchObject({
    entries: [{ group: 'nix' }],
    revealed: { password: 'fresh-password-31' },
  });
});

test.each(['update', 'groups.add', 'groups.remove', 'groups.setDefault'] as const)(
  'it applies %s with no passkey answer',
  async (write) => {
    const ctx = await setupTest();
    const added = await ctx.addWithoutTap();
    const before = await ctx.readVaultState();
    const outcome = await ctx.refusalOf(ctx.writes[write](added.account));
    const after = await ctx.readVaultState();

    expect({
      isRefused: outcome instanceof Error,
      isChanged: !Bun.deepEquals(after, before),
    }).toStrictEqual({
      isRefused: false,
      isChanged: true,
    });
  },
);

test('it sets a new secret on an unlocked entry with no passkey answer', async () => {
  const ctx = await setupTest();
  const added = await ctx.addEntry();

  await ctx.client.vault.update({
    account: added.account,
    secret: { password: 'fresh-password-31' },
  });

  const revealed = await ctx.reveal(added.account);

  expect(revealed).toStrictEqual({ password: 'fresh-password-31' });
});

test('it refuses a forget of an unlocked entry with no assertion, and forgets nothing', async () => {
  const ctx = await setupTest();
  const added = await ctx.addWithoutTap();
  const outcome = await ctx.refusalOf(ctx.client.vault.forget({ account: added.account }));
  const listed = await ctx.client.vault.list();

  expect({ outcome, states: listed.entries.map((entry) => entry.state) }).toMatchObject({
    outcome: { code: 'PASSKEY_REQUIRED' },
    states: ['ready'],
  });
});

test('it refuses a forget of an unlocked entry with an assertion bound to another request, and forgets nothing', async () => {
  const ctx = await setupTest();
  const added = await ctx.addWithoutTap();

  const assertion = await ctx.sign({
    kind: 'vault_write',
    request: { op: 'forget', account: 'another-entry' },
  });

  const outcome = await ctx.refusalOf(
    ctx.client.vault.forget({ account: added.account, passkey: assertion }),
  );

  const listed = await ctx.client.vault.list();

  expect({ outcome, states: listed.entries.map((entry) => entry.state) }).toMatchObject({
    outcome: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
    states: ['ready'],
  });
});

test('it forgets an unlocked entry with no assertion inside the passkey window', async () => {
  const ctx = await setupTest();
  const added = await ctx.addWithoutTap();

  await ctx.openWindow();
  await ctx.client.vault.forget({ account: added.account });

  const listed = await ctx.client.vault.list();

  expect(
    listed.entries.filter((entry) => entry.account === added.account).map((entry) => entry.state),
  ).toStrictEqual(['forgotten']);
});

test.each(['unlock', 'update', 'forget'] as const)(
  'it refuses %s of a locked entry with no assertion inside the passkey window',
  async (op) => {
    const ctx = await setupTest();
    const account = await ctx.locked.addEntry();

    await ctx.locked.lockAs.sealed(account);
    await ctx.openWindow();

    const calls = {
      unlock: () => ctx.client.vault.unlock({ account }),
      update: () => ctx.client.vault.update({ account, secret: { password: 'fresh-password-31' } }),
      forget: () => ctx.client.vault.forget({ account }),
    };

    const outcome = await ctx.refusalOf(calls[op]());

    expect(outcome).toMatchObject({ code: 'PASSKEY_REQUIRED' });
  },
);

test('it moves an entry to a group that an allow rule covers with an assertion, and refuses it with none', async () => {
  const ctx = await setupTest();
  const club = await ctx.groupAdd('club');
  const added = await ctx.addWithoutTap();

  await ctx.writeAllowRules({ 'allow-club': [club.shortID] });

  const fields = { account: added.account, group: 'club' };

  const withoutTap = await ctx.refusalOf(ctx.client.vault.update(fields));

  await ctx.client.vault.update({
    ...fields,
    passkey: await ctx.sign({ kind: 'vault_write', request: { op: 'update', fields } }),
  });

  const group = await ctx.readGroupOf(added.account);

  expect({ withoutTap, group }).toMatchObject({
    withoutTap: { code: 'PASSKEY_REQUIRED' },
    group: 'club',
  });
});

test('it refuses the write of a move that a rule widens after the passkey check passed with no tap', async () => {
  const ctx = await setupTest();
  const club = await ctx.groupAdd('club');
  const added = await ctx.addWithoutTap();

  await ctx.writeAllowRules({ 'allow-club': [club.shortID] });

  const untapped = await ctx.writeUpdate({
    account: added.account,
    group: 'club',
    isTapped: false,
  });

  const groupAfterRefusal = await ctx.readGroupOf(added.account);
  const tapped = await ctx.writeUpdate({ account: added.account, group: 'club', isTapped: true });

  expect({ untapped, groupAfterRefusal, tapped }).toMatchObject({
    untapped: { kind: 'tap_required' },
    groupAfterRefusal: 'household',
    tapped: { kind: 'updated' },
  });
});

test('it moves an entry to a group that an allow rule covers with no assertion inside the passkey window', async () => {
  const ctx = await setupTest();
  const club = await ctx.groupAdd('club');
  const added = await ctx.addWithoutTap();

  await ctx.writeAllowRules({ 'allow-club': [club.shortID] });
  await ctx.openWindow();
  await ctx.client.vault.update({ account: added.account, group: 'club' });

  const group = await ctx.readGroupOf(added.account);

  expect(group).toBe('club');
});

test('it moves an entry between two groups that no allow rule covers with no assertion', async () => {
  const ctx = await setupTest();
  const harbour = await ctx.groupAdd('harbour');

  await ctx.groupAdd('club');

  const added = await ctx.addWithoutTap();

  await ctx.writeAllowRules({ 'allow-harbour': [harbour.shortID] });
  await ctx.client.vault.update({ account: added.account, group: 'club' });

  const group = await ctx.readGroupOf(added.account);

  expect(group).toBe('club');
});

test('it moves an entry out of a group that an allow rule covers with no assertion', async () => {
  const ctx = await setupTest();
  const club = await ctx.groupAdd('club');
  const added = await ctx.client.vault.add({ ...ctx.addFields, group: 'club' });

  await ctx.writeAllowRules({ 'allow-club': [club.shortID] });
  await ctx.client.vault.update({ account: added.account, group: 'household' });

  const group = await ctx.readGroupOf(added.account);

  expect(group).toBe('household');
});

test('it names each group by a short ID that the list returns and a rule can name', async () => {
  const ctx = await setupTest();
  const added = await ctx.groupAdd('nix');
  const listed = await ctx.client.vault.groups.list();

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

test('#lock with no passkey leaves a secret that no key store read opens, destroys the old key, and the entry then needs a tap to reveal', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();
  const before = await ctx.locked.readRow(account);

  await seedLockKey(ctx.api.vault.context, ctx.locked.first.authenticator.credentialID);

  await ctx.client.vault.lock({ account });

  const after = await ctx.locked.readRow(account);

  invariant(before && after, 'the entry exists');

  const keyIDs = await ctx.locked.readKeyIDs();

  expect({
    isLocked: after.is_locked,
    plainRead: await readSealedValue(ctx.api.context.log, after.secret_key_id, 'secret'),
    oldKeyHeld: keyIDs.includes(before.secret_key_id),
    withoutKey: await ctx.refusalOf(ctx.reveal(account)),
  }).toMatchObject({
    isLocked: 1,
    plainRead: null,
    oldKeyHeld: false,
    withoutKey: { code: 'KEY_MISMATCH' },
  });
});

test('#lock refuses NO_LOCK_KEY and changes nothing while the vault has no lock key pair', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();
  const before = await ctx.locked.readRow(account);
  const keysBefore = await ctx.locked.readKeyIDs();
  const refusal = await ctx.refusalOf(ctx.client.vault.lock({ account }));

  expect({
    refusal,
    row: await ctx.locked.readRow(account),
    keys: await ctx.locked.readKeyIDs(),
  }).toMatchObject({ refusal: { code: 'NO_LOCK_KEY' }, row: before, keys: keysBefore });
});

test('#lock refuses NO_LOCK_KEY once the last passkey with a copy is revoked', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await seedLockKey(ctx.api.vault.context, ctx.locked.first.authenticator.credentialID);

  await ctx.locked.revoke(ctx.locked.first, ctx.locked.second);

  const refusal = await ctx.refusalOf(ctx.client.vault.lock({ account }));
  const row = await ctx.locked.readRow(account);

  expect({ refusal, isLocked: row?.is_locked }).toMatchObject({
    refusal: { code: 'NO_LOCK_KEY' },
    isLocked: 0,
  });
});

test('#reveal refuses a prf whose credential is not the assertion own', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);

  const asked = await ctx.locked.tap(ctx.locked.first, {
    kind: 'locked_answer',
    account,
    op: 'reveal',
  });

  const passkey = asked.passkey;

  const refusal = await ctx.refusalOf(
    ctx.client.vault.reveal({
      account,
      passkey,
      prf: {
        credentialID: ctx.locked.second.authenticator.credentialID,
        output: new Uint8Array(32).toBase64({ alphabet: 'base64url' }),
      },
    }),
  );

  expect(refusal).toMatchObject({ code: 'PRF_MISMATCH' });
});

test('#reveal refuses a prf from a credential that holds no copy', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);

  const refusal = await ctx.refusalOf(ctx.locked.act.reveal(account, ctx.locked.second));

  expect(refusal).toMatchObject({ code: 'NO_COPY' });
});

test('#reveal refuses a locked entry that is asked with no prf', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);

  const asked = await ctx.locked.tap(ctx.locked.first, {
    kind: 'locked_answer',
    account,
    op: 'reveal',
  });

  const passkey = asked.passkey;

  const refusal = await ctx.refusalOf(ctx.client.vault.reveal({ account, passkey }));

  expect(refusal).toMatchObject({ code: 'NO_PRF' });
});

test('#reveal refuses a PRF output that did not wrap the key', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);

  const asked = await ctx.locked.tap(ctx.locked.first, {
    kind: 'locked_answer',
    account,
    op: 'reveal',
  });

  const passkey = asked.passkey;

  const refusal = await ctx.refusalOf(
    ctx.client.vault.reveal({
      account,
      passkey,
      prf: {
        credentialID: passkey.id,
        output: new Uint8Array(32).toBase64({ alphabet: 'base64url' }),
      },
    }),
  );

  expect(refusal).toMatchObject({ code: 'NO_COPY' });
});

test('#reveal opens an entry locked for 2 of its own passkeys with either one', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account, [ctx.locked.first, ctx.locked.second]);

  expect({
    first: await ctx.locked.revealPassword(account, ctx.locked.first),
    second: await ctx.locked.revealPassword(account, ctx.locked.second),
  }).toStrictEqual({ first: ctx.password, second: ctx.password });
});

test('#update on a locked entry keeps the wrappers and reveals the new secret', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account, [ctx.locked.first, ctx.locked.second]);

  const before = await ctx.locked.readWrapperRows(account);

  await ctx.locked.act.update(account, 'Nq8-another-password-31', ctx.locked.second);

  expect({
    wrappers: await ctx.locked.readWrapperRows(account),
    revealed: await ctx.locked.revealPassword(account, ctx.locked.first),
  }).toStrictEqual({ wrappers: before, revealed: 'Nq8-another-password-31' });
});

test('#update refuses a new secret on a locked entry when the prf is from a credential with no copy', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);

  const refusal = await ctx.refusalOf(
    ctx.locked.act.update(account, 'Nq8-another-password-31', ctx.locked.second),
  );

  expect(refusal).toMatchObject({ code: 'NO_COPY' });
});

test('#update holds the new secret of a locked entry in no clear place of the challenge, the database or the log', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);

  const newPassword = 'Nq8-another-password-31';
  const fields = { account, secret: { password: newPassword } };

  const issued = await ctx.client.passkeys.challenge({
    for: { kind: 'locked_answer', account, op: 'update', fields },
  });

  await ctx.locked.act.update(account, newPassword);

  expect({
    challenge: JSON.stringify(issued).includes(newPassword),
    places: await ctx.readClearPlaces(newPassword),
    oldPlaces: await ctx.readClearPlaces(ctx.password),
  }).toStrictEqual({ challenge: false, places: [], oldPlaces: [] });
});

test('#unlock reveals with no prf and leaves no wrapper', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account, [ctx.locked.first, ctx.locked.second]);

  const rows = await ctx.locked.readWrapperRows(account);

  const wrapperKeyIDs = rows.map((wrapper) => wrapper.key_id);

  await ctx.locked.act.unlock(account);

  const keyIDs = await ctx.locked.readKeyIDs();
  const row = await ctx.locked.readRow(account);

  const asked = await ctx.locked.tap(ctx.locked.first, {
    kind: 'locked_answer',
    account,
    op: 'reveal',
  });

  const passkey = asked.passkey;

  const revealed = await ctx.client.vault.reveal({ account, passkey });

  expect({
    isLocked: row?.is_locked,
    wrappers: await ctx.locked.readWrapperRows(account),
    wrapperKeysHeld: wrapperKeyIDs.some((keyID) => keyIDs.includes(keyID)),
    revealed: 'password' in revealed ? revealed.password : revealed.number,
  }).toStrictEqual({ isLocked: 0, wrappers: [], wrapperKeysHeld: false, revealed: ctx.password });
});

test('#list shows the label, group, username and origins of a locked entry', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);

  const listed = await ctx.client.vault.list();

  expect(listed.entries).toStrictEqual([
    {
      account,
      kind: 'password',
      label: 'forum login of the garden club',
      group: 'household',
      isLocked: true,
      isAssistantOwned: false,
      origins: ['https://forum.example.org'],
      username: 'sam@example.net',
      state: 'ready',
    },
  ]);
});

test('#revoke refuses the passkey that holds the last copy of a locked entry', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);

  const revoke = await ctx.locked.tap(ctx.locked.second, {
    kind: 'revoke',
    passkeyID: ctx.locked.first.passkeyID,
  });

  const refusal = await ctx.refusalOf(
    ctx.client.passkeys.revoke({
      clientActionID: crypto.randomUUID(),
      passkeyID: ctx.locked.first.passkeyID,
      passkey: revoke.passkey,
    }),
  );

  expect(refusal).toMatchObject({ code: 'PASSKEY_NEEDED' });
});

test('#revoke through the host refuses the passkey that holds the last copy of a locked entry and revokes nothing', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);

  const refusal = await ctx.refusalOf(ctx.locked.hostRevoke(ctx.locked.first));
  const wrappers = await ctx.locked.readWrapperRows(account);

  expect({
    refusal,
    credentials: wrappers.map((wrapper) => wrapper.credential_id),
    revealed: await ctx.locked.revealPassword(account),
  }).toMatchObject({
    refusal: { code: 'PASSKEY_NEEDED' },
    credentials: [ctx.locked.first.authenticator.credentialID],
    revealed: ctx.password,
  });
});

test('#revoke removes the wrapper of a passkey that holds a copy that is not the last', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account, [ctx.locked.first, ctx.locked.second]);

  const rowsBefore = await ctx.locked.readWrapperRows(account);

  const second = rowsBefore.find(
    (wrapper) => wrapper.credential_id === ctx.locked.second.authenticator.credentialID,
  );

  const revoke = await ctx.locked.tap(ctx.locked.first, {
    kind: 'revoke',
    passkeyID: ctx.locked.second.passkeyID,
  });

  await ctx.client.passkeys.revoke({
    clientActionID: crypto.randomUUID(),
    passkeyID: ctx.locked.second.passkeyID,
    passkey: revoke.passkey,
  });

  const keyIDs = await ctx.locked.readKeyIDs();
  const rowsAfter = await ctx.locked.readWrapperRows(account);

  expect({
    credentials: rowsAfter.map((wrapper) => wrapper.credential_id),
    keyHeld: keyIDs.includes(second?.key_id ?? ''),
  }).toStrictEqual({
    credentials: [ctx.locked.first.authenticator.credentialID],
    keyHeld: false,
  });
});

test('#forget destroys every wrapper of the entry', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account, [ctx.locked.first, ctx.locked.second]);

  const rows = await ctx.locked.readWrapperRows(account);

  const wrapperKeyIDs = rows.map((wrapper) => wrapper.key_id);

  const forgotten = await ctx.api.vault.forgetEntry(account, () => Promise.resolve(true), true);
  const keyIDs = await ctx.locked.readKeyIDs();

  expect({
    forgotten: forgotten.kind,
    wrappers: await ctx.locked.readWrapperRows(account),
    wrapperKeysHeld: wrapperKeyIDs.filter((keyID) => keyIDs.includes(keyID)),
  }).toStrictEqual({ forgotten: 'forgotten', wrappers: [], wrapperKeysHeld: [] });
});

test('#unlock writes the record that makes a backup due, as a lock and a removed wrapper do', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  const readDestroyed = async () => {
    const records = await readRecords(ctx.api.context.log, {
      afterSequence: 0,
      kinds: ['vault.keys_destroyed'],
    });

    return records.map((record) => record.record.payload['cause']);
  };

  await ctx.locked.act.lock(account, [ctx.locked.first, ctx.locked.second]);

  const revoke = await ctx.locked.tap(ctx.locked.first, {
    kind: 'revoke',
    passkeyID: ctx.locked.second.passkeyID,
  });

  await ctx.client.passkeys.revoke({
    clientActionID: crypto.randomUUID(),
    passkeyID: ctx.locked.second.passkeyID,
    passkey: revoke.passkey,
  });

  await ctx.locked.act.unlock(account);

  const causes = await readDestroyed();

  expect(causes).toStrictEqual(['lock', 'copy_removed', 'unlock']);
});

test('#lock returns the backup state of the keys it destroyed', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await seedLockKey(ctx.api.vault.context, ctx.locked.first.authenticator.credentialID);

  const locked = await ctx.client.vault.lock({ account });

  expect(locked).toStrictEqual({ backup: { state: 'pending' } });
});

test.each([
  ['an entry sealed to the lock public key', 'sealed'],
  ['an entry locked for its own passkeys', 'legacy'],
] as const)(
  '#forget refuses %s with a tap of a vault write, while the passkey window is open',
  async (_title, how) => {
    const ctx = await setupTest();
    const account = await ctx.locked.addEntry();

    await ctx.locked.lockAs[how](account);

    // a tap for another write opens the passkey window, which covers a later write of the vault
    await ctx.openWindow();

    const refusals = {
      withoutTap: await ctx.refusalOf(ctx.client.vault.forget({ account })),
      writeTap: await ctx.refusalOf(ctx.forget(account)),
    };

    const listed = await ctx.client.vault.list();

    const states = listed.entries.filter((entry) => entry.account === account);

    expect({ refusals, states: states.map((entry) => entry.state) }).toMatchObject({
      refusals: {
        withoutTap: { code: 'PASSKEY_REQUIRED' },
        writeTap: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
      },
      states: ['ready'],
    });
  },
);

test('#forget erases a locked entry with a fresh tap bound to the forget of that entry', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.lockAs.sealed(account);
  await ctx.locked.act.forget(account);

  const listed = await ctx.client.vault.list();

  expect(listed.entries).toMatchObject([{ account, state: 'forgotten' }]);
});

test('#removeUnusedEntry removes an entry that is not locked', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();
  const isGone = await ctx.api.vault.removeUnusedEntry(account);
  const listed = await ctx.client.vault.list();

  expect({ isGone, entries: listed.entries }).toMatchObject({
    isGone: true,
    entries: [{ account, state: 'forgotten' }],
  });
});

test('#removeUnusedEntry leaves a locked entry in place, because only a tap forgets it', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.lockAs.sealed(account);

  const isGone = await ctx.api.vault.removeUnusedEntry(account);
  const listed = await ctx.client.vault.list();

  expect({ isGone, entries: listed.entries }).toMatchObject({
    isGone: false,
    entries: [{ account, state: 'ready' }],
  });
});

test('#forget refuses a tap bound to the forget of another locked entry', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.lockAs.sealed(account);

  const tapped = await ctx.locked.tap(ctx.locked.first, {
    kind: 'locked_answer',
    account: 'another-entry',
    op: 'forget',
  });

  const refusal = await ctx.refusalOf(
    ctx.client.vault.forget({ account, passkey: tapped.passkey }),
  );

  expect(refusal).toMatchObject({ code: 'PASSKEY_FAILED', data: { reason: 'binding' } });
});

test('#forgetEntry refuses a forget that was allowed while the entry was unlocked, once a lock commits first, and leaves the key that an approved action holds', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  const credentialID = ctx.locked.first.authenticator.credentialID;

  const seeded = await seedLockKey(ctx.api.vault.context, credentialID);

  await ctx.client.vault.lock({ account });

  const challenge = await ctx.api.vault.lockReader.readEntryChallenge(account);

  const copy = challenge.lock?.copies.at(0);

  invariant(challenge.lock !== null && copy !== undefined, 'the entry is sealed to the lock key');

  const privateKey = await seeded.lock.openCopy(copy.wrapped, seeded.wrapOf(credentialID));
  const entryKey = await seeded.lock.openEntryKey(challenge.lock.entryKey, privateKey);

  // the tap of an approval opens the entry's key for its action, which then waits for its attempt
  const refused = await withWriteTransaction(ctx.api.writer, (tx) =>
    ctx.api.vault.freshTap.open(tx, {
      target: { actionID: 'action-of-the-approval', subject: account, revision: null },
      credentialID,
      prf: undefined,
      entryKey,
    }),
  );

  invariant(refused === null, 'the tap opened the key');

  // the caller checked a vault write tap while the entry was unlocked, so it names no entry tap
  const result = await ctx.api.vault.forgetEntry(account, () => Promise.resolve(true), false);
  const listed = await ctx.client.vault.list();

  expect({
    result,
    states: listed.entries.map((entry) => entry.state),
    isKeyHeld: ctx.api.vault.freshTap.isHeld('action-of-the-approval'),
  }).toStrictEqual({
    result: { kind: 'tap_required' },
    states: ['ready'],
    isKeyHeld: true,
  });
});

test('#revoke leaves a passkey live while the vault is off and it holds a copy', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account, [ctx.locked.first, ctx.locked.second]);

  const guard = makeVaultOffRevokeGuard();

  const needed = await withWriteTransaction(ctx.api.writer, (tx) =>
    Promise.all([
      guard.probeNeeded(tx, ctx.locked.second.authenticator.credentialID),
      guard.probeNeeded(tx, 'credential-with-no-copy'),
    ]),
  );

  expect(needed).toStrictEqual([true, false]);
});

test('#reveal answers a forgotten locked entry with the removed secret', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();

  await ctx.locked.act.lock(account);
  await ctx.api.vault.forgetEntry(account, () => Promise.resolve(true), true);

  const revealed = await ctx.client.vault.reveal({
    account,
    passkey: await ctx.sign({ kind: 'locked_answer', account, op: 'reveal' }),
  });

  expect(revealed).toStrictEqual({ password: '[secret removed]' });
});

test('it reveals a card as its number, expiry and code after a fresh tap, and refuses with no tap', async () => {
  const ctx = await setupTest();

  ctx.card.bind();

  const added = await ctx.card.add();
  const withoutTap = await ctx.refusalOf(ctx.client.vault.reveal({ account: added.account }));
  const revealed = await ctx.reveal(added.account);

  expect({ withoutTap, revealed }).toMatchObject({
    withoutTap: { code: 'PASSKEY_REQUIRED' },
    revealed: ctx.card.secret,
  });
});

test('it reveals a locked card as its number, expiry and code with the PRF output of a passkey that holds it', async () => {
  const ctx = await setupTest();

  ctx.card.bind();

  const added = await ctx.card.add();

  await ctx.locked.act.lock(added.account);

  const revealed = await ctx.locked.act.reveal(added.account);

  expect(revealed).toStrictEqual(ctx.card.secret);
});

test('it reveals [secret removed] for a forgotten card, as for a forgotten password', async () => {
  const ctx = await setupTest();

  ctx.card.bind();

  const added = await ctx.card.add();

  await ctx.api.vault.forgetEntry(added.account, () => Promise.resolve(true));

  const revealed = await ctx.reveal(added.account);

  expect(revealed).toStrictEqual({ password: '[secret removed]' });
});

test('#list shows no backup state before a key is destroyed and the pending state after a lock', async () => {
  const ctx = await setupTest();
  const account = await ctx.locked.addEntry();
  const before = await ctx.client.vault.list();

  await ctx.locked.act.lock(account);

  const after = await ctx.client.vault.list();

  expect([before.backup, after.backup]).toStrictEqual([null, { state: 'pending' }]);
});

test('#sweepKeys keeps the mark of a removed key until the record that makes a backup due is written', async () => {
  const ctx = await setupTest();

  const keyID = crypto.randomUUID();

  await withWriteTransaction(ctx.api.writer, (tx) =>
    writeKeyMark(tx, ctx.api.vault.context, keyID),
  );

  await ctx.api.vault.sweepKeys();

  const marksAfterSweep = await ctx.locked.readMarkIDs();

  await ctx.api.vault.writeDefaultGroup();

  const causes = await readRecords(ctx.api.context.log, {
    afterSequence: 0,
    kinds: ['vault.keys_destroyed'],
  });

  expect({
    marksAfterSweep,
    marksAfterRecord: await ctx.locked.readMarkIDs(),
    causes: causes.map((record) => record.record.payload['cause']),
  }).toStrictEqual({ marksAfterSweep: [keyID], marksAfterRecord: [], causes: ['swept'] });
});
