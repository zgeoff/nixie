import { expect, onTestFinished, test } from 'bun:test';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { listOwnerSchemas } from '@heynixie/kernel';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { createNoFiles, createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildEarlierLock } from '@heynixie/vault/test-utils';
import invariant from 'tiny-invariant';
import { readStagedVault } from './read-staged-vault.ts';
import { buildV1VaultContents } from './test-utils/build-v1-vault-contents.ts';
import type { V1VaultFixture } from './test-utils/build-v1-vault-contents.ts';
import { v1Vault } from './v1-vault.ts';

async function setupTest() {
  const passkeysTable =
    'create table passkeys (passkey_id text primary key, credential_id text not null, revoked_at integer) strict';

  const store = await createTestStore(listOwnerSchemas([]));

  const ids = createTestIDs();

  const log = openEventLog({
    keyRing: openLocalKeyRing(ids.bytes(32)),
    ids,
    projections: [],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf: (sequence) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    actors: { ownerID: 'person', assistantID: 'assistant', systemID: 'system/history' },
    fingerprint: () => '',
    files: createNoFiles(),
  };

  return {
    target,
    importer: v1Vault(),

    openSource: (
      fixture: Pick<V1VaultFixture, 'copies' | 'entries' | 'failedFills' | 'lock'>,
      extraSQL: readonly string[] = [],
    ) => {
      const contents = buildV1VaultContents({ ...fixture, fromSequence: 1, atMs: 5000 });

      const created = createV1TestSource({
        ...contents,
        extraSQL: [passkeysTable, ...contents.extraSQL, ...extraSQL],
      });

      onTestFinished(() => {
        created.close();
      });

      return created.source;
    },

    // Who added each entry, when, and the old record that it names.
    readAdded: () =>
      target.read(async (tx, opened) => {
        const events = await opened.read(tx, { limit: 100 });

        return events
          .filter((event) => event.kind === 'vault.entry-added')
          .map((event) => ({
            entryID: event.subject.id,
            actorID: event.actorID,
            atMs: event.atMs,
            references: event.references,
          }));
      }),
  };
}

test('it brings over a password, a card, a group and a forgotten entry under their v1 IDs', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource({
    entries: [
      {
        entryID: 'aaaaaaaa-0000-4000-8000-0000000000e1',
        account: 'a7q2m9x4kd',
        label: 'Tide shop',
        secret: 'low-tide-at-dawn',
        username: 'marlow',
        sites: ['https://shop.test'],
        version: 3,
      },
      {
        entryID: 'aaaaaaaa-0000-4000-8000-0000000000e2',
        account: 'b7q2m9x4kd',
        kind: 'card',
        label: 'Garden card',
        secret: '{"number":"4000111122223333","expiry":"11/31","code":"907"}',
      },
      {
        entryID: 'aaaaaaaa-0000-4000-8000-0000000000e3',
        account: 'c7q2m9x4kd',
        label: 'Old shed',
        secret: '',
        state: 'forgotten',
      },
    ],
    failedFills: ['a7q2m9x4kd'],
  });

  const refusals = await ctx.importer.check(source);
  const report = await ctx.importer.run(source, ctx.target);
  const mismatches = await ctx.importer.verify(source, ctx.target);
  const staged = await readStagedVault(ctx.target);

  const none = { pending: 0, unrepresentable: 0 };

  expect({ refusals, report, mismatches }).toStrictEqual({
    refusals: [],
    mismatches: [],
    report: {
      counts: {
        'vault.groups': 1,
        'vault.entries': 2,
        'vault.locked': 0,
        'vault.forgotten': 1,
      },
      accounted: {
        vault_entries: { kind: 'rows', imported: 3, skipped: 0, ...none },
        vault_groups: { kind: 'rows', imported: 1, skipped: 0, ...none },
        vault_lock: { kind: 'rows', imported: 0, skipped: 0, ...none },
        vault_lock_copies: { kind: 'rows', imported: 0, skipped: 0, ...none },
        locked_wrappers: { kind: 'rows', imported: 0, skipped: 0, ...none },
        vault_key_marks: { kind: 'derived', reason: expect.any(String) },
      },
      excluded: [],
      unseen: [
        { what: 'pages where a sign-in failed', detail: expect.stringMatching(/^1 pages/u) },
      ],
    },
  });

  const kept = { groupID: 'aaaaaaaa-0000-4000-8000-0000000000d1', isAssistantOwned: false };

  expect(Object.fromEntries(staged.entries)).toStrictEqual({
    'aaaaaaaa-0000-4000-8000-0000000000e3': {
      ...kept,
      shortID: 'c7q2m9x4kd',
      kind: 'password',
      live: null,
    },
    'aaaaaaaa-0000-4000-8000-0000000000e1': {
      ...kept,
      shortID: 'a7q2m9x4kd',
      kind: 'password',
      live: {
        label: 'Tide shop',
        username: 'marlow',
        sites: ['https://shop.test'],
        isPending: false,
        version: 3,
        values: [{ value: 'low-tide-at-dawn', key: null }],
      },
    },
    'aaaaaaaa-0000-4000-8000-0000000000e2': {
      ...kept,
      shortID: 'b7q2m9x4kd',
      kind: 'card',
      live: {
        label: 'Garden card',
        username: null,
        sites: [],
        isPending: false,
        version: 1,
        values: [
          {
            value: '{"number":"4000111122223333","expiry":"11/31","code":"907"}',
            key: null,
          },
        ],
      },
    },
  });
});

test.each([
  { kind: 'password', sites: ['https://shop.test'] },
  { kind: 'card', sites: [] },
] as const)(
  'it brings over a locked $kind, still closed, with the copy of each live passkey',
  async (row) => {
    const ctx = await setupTest();

    const earlier = buildEarlierLock();

    const source = ctx.openSource(
      {
        lock: earlier.lock,
        entries: [
          {
            entryID: earlier.sealed.boundTo,
            account: 'a7q2m9x4kd',
            kind: row.kind,
            label: 'Tide shop',
            secret: earlier.sealed.value,
            sites: row.sites,
            lockedWith: earlier.sealed.key,
          },
        ],
        copies: [
          { credentialID: 'shed-key', copy: 'A'.repeat(88) },
          { credentialID: 'lost-key', copy: 'B'.repeat(88) },
        ],
      },
      [
        "insert into passkeys values ('passkey-1', 'shed-key', null)",
        "insert into passkeys values ('passkey-2', 'lost-key', 4000)",
      ],
    );

    const refusals = await ctx.importer.check(source);
    const report = await ctx.importer.run(source, ctx.target);
    const mismatches = await ctx.importer.verify(source, ctx.target);
    const staged = await readStagedVault(ctx.target);

    expect({ refusals, mismatches, excluded: report.excluded }).toStrictEqual({
      refusals: [],
      mismatches: [],
      excluded: [
        {
          table: 'vault_lock_copies',
          rows: 1,
          reason: 'the passkey was removed, so its copy opens nothing',
        },
      ],
    });

    const entry = staged.entries.get(earlier.sealed.boundTo);

    expect({
      copies: staged.lock.copies,
      kind: entry?.kind,
      values: entry?.live?.values,
    }).toStrictEqual({
      copies: new Map([['passkey-1', 'A'.repeat(88)]]),
      kind: row.kind,
      values: [{ value: earlier.sealed.value.replace(/=+$/u, ''), key: earlier.sealed.key }],
    });
  },
);

test('it leaves out a copy that is gone or broken, because the recovery code still opens the lock', async () => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();

  const source = ctx.openSource(
    {
      lock: earlier.lock,
      entries: [
        {
          entryID: earlier.sealed.boundTo,
          account: 'a7q2m9x4kd',
          label: 'Tide shop',
          secret: earlier.sealed.value,
          sites: ['https://shop.test'],
          lockedWith: earlier.sealed.key,
        },
      ],
      copies: [
        { credentialID: 'shed-key', copy: 'A'.repeat(88) },
        { credentialID: 'desk-key', copy: 'too short' },
        { credentialID: 'gone-key', copy: 'B'.repeat(88) },
      ],
    },
    [
      "insert into passkeys values ('passkey-1', 'shed-key', null)",
      "insert into passkeys values ('passkey-2', 'desk-key', null)",
      "insert into passkeys values ('passkey-3', 'gone-key', null)",
      "update vault_lock_copies set key_id = 'gone' where credential_id = 'gone-key'",
    ],
  );

  const refusals = await ctx.importer.check(source);
  const report = await ctx.importer.run(source, ctx.target);
  const mismatches = await ctx.importer.verify(source, ctx.target);
  const staged = await readStagedVault(ctx.target);

  expect({
    refusals,
    mismatches,
    excluded: report.excluded,
    copies: staged.lock.copies,
  }).toStrictEqual({
    refusals: [],
    mismatches: [],
    excluded: [
      {
        table: 'vault_lock_copies',
        rows: 2,
        reason:
          "the copy can't be read, so open the lock with your recovery code to give that passkey a new one",
      },
    ],
    copies: new Map([['passkey-1', 'A'.repeat(88)]]),
  });
});

test('it names whoever added each entry, and the old record of it', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource({
    entries: [
      {
        entryID: 'aaaaaaaa-0000-4000-8000-0000000000e1',
        account: 'a7q2m9x4kd',
        label: 'Tide shop',
        secret: 'low-tide-at-dawn',
        state: 'pending',
        isAssistantOwned: true,
      },
    ],
  });

  await ctx.importer.run(source, ctx.target);

  const added = await ctx.readAdded();

  expect(added).toStrictEqual([
    {
      entryID: 'aaaaaaaa-0000-4000-8000-0000000000e1',
      actorID: 'assistant',
      atMs: 5000,
      references: [
        { role: 'cause', target: { type: 'event', id: '00000000-0000-4000-8000-000000000002' } },
      ],
    },
  ]);
});

test('it ties each old record of an entry to it, but for one that v1 forgot', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource({
    entries: [
      {
        entryID: 'aaaaaaaa-0000-4000-8000-0000000000e1',
        account: 'a7q2m9x4kd',
        label: 'Tide shop',
        secret: 'low-tide-at-dawn',
      },
      {
        entryID: 'aaaaaaaa-0000-4000-8000-0000000000e3',
        account: 'c7q2m9x4kd',
        label: 'Old shed',
        secret: '',
        state: 'forgotten',
      },
    ],
    failedFills: ['a7q2m9x4kd', 'c7q2m9x4kd'],
  });

  invariant(ctx.importer.historyReferences !== undefined, 'the importer names its copies');

  const references = await ctx.importer.historyReferences(source);

  const copies = [
    { role: 'copies', target: { type: 'vault.entry', id: 'aaaaaaaa-0000-4000-8000-0000000000e1' } },
  ];

  expect([...references]).toStrictEqual([
    [2, copies],
    [4, copies],
  ]);
});

test.each(['password', 'card'] as const)(
  'it refuses a %s that v1 locked for each passkey apart, and names it',
  async (kind) => {
    const ctx = await setupTest();

    const source = ctx.openSource({
      entries: [
        {
          entryID: 'aaaaaaaa-0000-4000-8000-0000000000e1',
          account: 'a7q2m9x4kd',
          label: 'Tide shop',
          secret: 'sealed',
          kind,
          lockedWith: null,
        },
      ],
    });

    const refusals = await ctx.importer.check(source);

    expect(refusals).toStrictEqual([
      {
        code: 'vault-entry-locked',
        detail: expect.stringMatching(
          /^“Tide shop” can’t come in, because no recovery code opens its lock/u,
        ),
      },
    ]);
  },
);

test('it refuses a source whose keys.db lost a password, without a word of what the vault keeps', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource(
    {
      entries: [
        {
          entryID: 'aaaaaaaa-0000-4000-8000-0000000000e1',
          account: 'a7q2m9x4kd',
          label: 'Tide shop',
          secret: 'low-tide-at-dawn',
        },
      ],
    },
    ["update vault_entries set secret_key_id = 'gone'"],
  );

  const refusals = await ctx.importer.check(source);

  expect(refusals).toStrictEqual([
    {
      code: 'source-damaged',
      detail:
        "keys.db doesn't hold what “Tide shop” keeps in the vault. Restore the v1 data from a backup taken by v1, and import again.",
    },
  ]);
});

test.each([
  ['no vault table', 'drop table vault_entries', /no such table: vault_entries/u],
  ['sites that are no list', "update vault_entries set origins = 'shop'", /JSON|origins/u],
  ['a state that v1 never had', "update vault_entries set state = 'lost'", /state holds a value/u],
])('it refuses a source with %s', async (_case, sql, detail) => {
  const ctx = await setupTest();

  const source = ctx.openSource(
    {
      entries: [
        {
          entryID: 'aaaaaaaa-0000-4000-8000-0000000000e1',
          account: 'a7q2m9x4kd',
          label: 'Tide shop',
          secret: 'low-tide-at-dawn',
        },
      ],
    },
    [sql],
  );

  const refusals = await ctx.importer.check(source);

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringMatching(detail) },
  ]);
});

test('it names an entry of the new store that differs from v1, and says nothing of its password', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource({
    entries: [
      {
        entryID: 'aaaaaaaa-0000-4000-8000-0000000000e1',
        account: 'a7q2m9x4kd',
        label: 'Tide shop',
        secret: 'low-tide-at-dawn',
      },
    ],
  });

  const changed = ctx.openSource({
    entries: [
      {
        entryID: 'aaaaaaaa-0000-4000-8000-0000000000e1',
        account: 'a7q2m9x4kd',
        label: 'Tide shop',
        secret: 'high-tide-at-noon',
      },
    ],
  });

  await ctx.importer.run(source, ctx.target);

  const mismatches = await ctx.importer.verify(changed, ctx.target);

  expect(mismatches).toStrictEqual([
    {
      what: 'vault entry aaaaaaaa-0000-4000-8000-0000000000e1',
      detail: 'the new store differs from what v1 gives',
    },
  ]);
});
