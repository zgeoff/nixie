import { expect, test } from 'bun:test';
import { buildTestClient, createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { readRecordKeys, runProjectionRebuild } from '@heynixie/log/records';
import { sql } from 'kysely';
import { z } from 'zod';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { startTestVault } from '../test-utils';

type Client = ReturnType<typeof buildTestClient>;

type VaultAddFields = Omit<Parameters<Client['vault']['add']>[0], 'passkey'>;

type Binding = Parameters<Client['passkeys']['challenge']>[0]['for'];

async function setupTest() {
  const origin = 'https://nixie.example.org';
  const password = 'Zk3-plain-password-77';
  const label = 'forum login of the garden club';

  const addFields: VaultAddFields = {
    kind: 'password',
    label,
    origins: ['https://forum.example.org'],
    username: 'sam@example.net',
    secret: { password },
    isAssistantOwned: false,
  };

  const api = await startTestVault();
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
    readEverything: async () => {
      const tables = await sql`
        select name from sqlite_master where type = 'table' and name not like 'sqlite_%'
      `.execute(api.writer.db);

      const dumps = [];
      const names = z.object({ name: z.string() }).array().parse(tables.rows);

      for (const table of names) {
        const rows = await sql`select * from ${sql.table(table.name)}`.execute(api.writer.db);

        dumps.push(
          JSON.stringify(rows.rows, (_key, value) =>
            value instanceof Uint8Array ? 'bytes' : value,
          ),
        );
      }

      return `${dumps.join('\n')}\n${api.logged.join('\n')}`;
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

  const everything = await ctx.readEverything();

  expect({
    hasPassword: everything.includes(ctx.password),
    hasLabel: everything.includes(ctx.label),
  }).toStrictEqual({ hasPassword: false, hasLabel: false });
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

test('it refuses a card entry while the wallet is off', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.refusalOf(ctx.client.vault.add({ ...ctx.addFields, kind: 'card' }));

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

  const keyIDs = [row?.label_key_id ?? '', row?.secret_key_id ?? ''];

  const before = await readRecordKeys(ctx.api.context.log, keyIDs);

  await ctx.forget(added.account);

  const after = await readRecordKeys(ctx.api.context.log, keyIDs);

  expect({ before: before.size, after: after.size }).toStrictEqual({ before: 2, after: 0 });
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
