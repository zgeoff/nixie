import { expect, onTestFinished, test } from 'bun:test';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { createInstallation, createKernelPorts } from '@heynixie/kernel';
import type { ImportInto } from '@heynixie/kernel/test-utils';
import {
  buildTestPlan,
  capabilityAllExcept,
  createTestIDs,
  manualClock,
  startInstalledHost,
} from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { createTestStore } from '@heynixie/storage/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createVault } from '../create-vault.ts';
import { buildCardSites } from '../entry/build-card-sites.ts';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { sealEarlierValue } from '../lock/cipher/test-utils/seal-earlier-value.ts';
import { buildVaultParts } from '../test-utils/build-vault-parts.ts';
import { importVault } from './import-vault.ts';
import { buildEarlierLock } from './test-utils/build-earlier-lock.ts';
import type { ImportedCopy, ImportedEntry, ImportedForgotten, ImportedLock } from './types.ts';

interface EarlierEntry extends Partial<Omit<ImportedEntry, 'label' | 'value'>> {
  readonly label: string;
  readonly password?: string;
  readonly sealed?: ReturnType<typeof buildEarlierLock>['sealed'];

  // What a sealed entry holds, which is a password unless it says so.
  readonly holds?: 'card' | 'password';
  readonly card?: { readonly number: string; readonly expiry: string; readonly code: string };
}

interface Given {
  readonly kept: readonly EarlierEntry[];
  readonly lock: ImportedLock | null;
  readonly copies?: readonly ImportedCopy[];
  readonly forgotten?: readonly ImportedForgotten[];
}

// A new installation that an import fills with an earlier nixie's secrets before it opens.
async function setupTest() {
  const store = await createTestStore([]);

  const ids = createTestIDs();

  const opening = {
    keyRing: openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32))),
    clock: manualClock(5000),
    ids,
    roles: { owner: 'Owner' },
  };

  const alsoKnown = new Set<string>();

  const ports = createKernelPorts();

  const create = () => {
    const parts = buildVaultParts();

    const vault = createVault({
      ...parts.options,
      clock: opening.clock,
      isPasskeyLive: (_wired, passkeyID) => Promise.resolve(passkeyID === 'fern'),
      hasPasskeyEnded: () => Promise.resolve(false),
      readAskedAction: ports.readAskedAction,
      readActionWork: ports.readActionWork,
    });

    const service = secrets.create({ alsoKnown, keyHolder: vault.keyHolder });

    return { vault, service, services: [service, ...parts.services] as const };
  };

  const write = (into: ImportInto<'owner'>, given: Given) =>
    into.write((tx, log) => {
      const added = { atMs: 1000, actorID: 'earlier-owner', sourceEventID: null };

      return importVault(tx, log, {
        actorID: 'earlier-owner',
        atMs: 2000,
        newID: ids.uuid,
        groups: [
          { groupID: 'shed', shortID: 'g7k2m9x4qd', name: 'garden', isDefault: true, added },
        ],
        entries: given.kept.map((kept, index) => {
          const { password, sealed, holds = 'password', card, ...entry } = kept;

          const open: ImportedEntry['value'] =
            card === undefined
              ? { kind: 'password', password: password ?? '' }
              : { kind: 'card', ...card };

          return {
            entryID: `entry-${String(index)}`,
            shortID: `a7q2m9x4k${String(index)}`,
            groupID: 'shed',
            isAssistantOwned: false,
            version: 1,
            added,
            username: 'marlow',
            sites: ['https://shop.test'],
            pending: null,
            ...entry,
            value: sealed === undefined ? open : { ...sealed, kind: 'locked', holds },
          };
        }),
        forgotten: given.forgotten ?? [],
        lock: given.lock,
        copies: given.copies ?? [],
      });
    });

  return {
    store,
    clock: opening.clock,

    // Each entry whose sign-up nixie said is unfinished.
    readOverdue: async () => {
      const read = await store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('subject_id')
          .where('kind', '=', 'vault.entry-overdue')
          .execute(),
      );

      return read.map((row) => row.subject_id);
    },

    // The subject that holds the present version of a secret.
    readSubjectID: async (ref: string) => {
      const read = await store.withReadTransaction((tx) =>
        sql`select subject_id from secrets_secret_current where ref = ${ref}`.execute(
          EVENTS_OWNER.toTables(tx),
        ),
      );

      return z.tuple([z.object({ subject_id: z.string() })]).parse(read.rows)[0].subject_id;
    },

    // Fills the installation.
    bringIn: async (given: Given) => {
      const first = create();
      const bring = (into: ImportInto<'owner'>) => write(into, given);

      const created = await createInstallation(
        { ...store, close: () => Promise.resolve() },
        {
          ...opening,
          build: () => ({
            plan: buildTestPlan({ features: [first.vault.feature], services: first.services }),
            imports: [bring],
          }),
        },
      );

      invariant(created.kind === 'created', created.kind);
    },

    open: async () => {
      const built = create();

      const plan = {
        features: [built.vault.feature],
        services: built.services,
        scrubText: built.service.scrubText,
        ports,
      };

      const started = await startInstalledHost(store, { ...opening, ...plan });

      invariant(started.kind === 'started', started.kind);

      onTestFinished(async () => {
        await started.host.stop({ graceMs: 0 });
      });

      const owner = started.host.actors.get('owner');

      invariant(owner !== undefined, 'the installation has an owner');

      const you = capabilityAllExcept(started.host, plan, owner, []);

      const readVault = async () => {
        const read = await you.act('vault.read-entries', {});

        invariant(read.kind === 'done', read.kind);

        return read.value;
      };

      return {
        vault: built.vault,
        host: started.host,
        you,
        readVault,

        // The secret of the first entry.
        readFirstRef: async () => {
          const vault = await readVault();

          const ref = vault.entries[0]?.refs[0];

          invariant(ref !== undefined, 'the import brought the entry in');

          return ref;
        },
      };
    },
  };
}

test('it lists each password, card and group of an earlier nixie, and shows what it kept', async () => {
  const ctx = await setupTest();

  await ctx.bringIn({
    lock: null,
    kept: [
      { label: 'Tide shop', password: 'low-tide-at-dawn', isAssistantOwned: true, version: 3 },
      {
        label: 'Garden card',
        username: null,
        sites: [],
        card: { number: '4000111122223333', expiry: '11/31', code: '907' },
      },
    ],
    forgotten: [
      {
        entryID: 'gone',
        shortID: 'a0q2m9x4kz',
        groupID: 'shed',
        isAssistantOwned: false,
        kind: 'password',
        added: { atMs: 500, actorID: 'earlier-owner', sourceEventID: null },
      },
    ],
  });

  const opened = await ctx.open();
  const vault = await opened.readVault();

  const shown = await Promise.all(
    vault.entries
      .flatMap((entry) => entry.refs)
      .map((ref) => opened.you.act('secrets.reveal', { ref })),
  );

  const kept = {
    shortID: expect.any(String),
    groupID: 'shed',
    isPending: false,
    isLocked: false,
    isForgotten: false,
  };

  expect(vault).toStrictEqual({
    groups: [{ groupID: 'shed', name: 'garden', isDefault: true }],
    takesCards: true,
    entries: [
      {
        ...kept,
        entryID: 'gone',
        shortID: 'a0q2m9x4kz',
        kind: 'password',
        label: null,
        username: null,
        sites: [],
        isAssistantOwned: false,
        isForgotten: true,
        refs: [],
        warning: null,
      },
      {
        ...kept,
        entryID: 'entry-0',
        kind: 'password',
        label: 'Tide shop',
        username: 'marlow',
        sites: ['https://shop.test'],
        isAssistantOwned: true,
        refs: [expect.any(String)],
        warning: null,
      },
      {
        ...kept,
        entryID: 'entry-1',
        kind: 'card',
        label: 'Garden card',
        username: null,
        sites: [],
        isAssistantOwned: false,
        refs: [expect.any(String)],
        warning: null,
      },
    ],
  });

  expect(shown.map((one) => (one.kind === 'done' ? one.value : one.kind))).toStrictEqual([
    { value: 'low-tide-at-dawn' },
    { value: '{"number":"4000111122223333","expiry":"11/31","code":"907"}' },
  ]);
});

test.each([
  ['at the time that it was due', { kind: 'due', atMs: 9000 } as const],
  ['at once when the earlier nixie said so', { kind: 'given' } as const],
])('it says that a sign-up is unfinished %s', async (_case, pending) => {
  const ctx = await setupTest();

  await ctx.bringIn({
    lock: null,
    kept: [{ label: 'Tide shop', password: 'low-tide-at-dawn', pending }],
  });

  await ctx.open();

  ctx.clock.advance(4000);

  await waitFor(async () => {
    const overdue = await ctx.readOverdue();

    expect(overdue).toStrictEqual(['entry-0']);
  });
});

test('it opens a password that an earlier nixie locked with the copy of its passkey', async () => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();
  const client = createTestLockClient();

  invariant(earlier.lock.recoveryCopy !== null, 'the earlier nixie made a recovery code');

  const recovery = { kind: 'recovery', code: earlier.code } as const;
  const passkey = { kind: 'passkey', passkeyID: 'fern' } as const;
  const earlierHalf = client.openCopy(earlier.lock.recoveryCopy, recovery, earlier.lock.salt);

  invariant(earlierHalf, 'the code opens the recovery copy');

  await ctx.bringIn({
    kept: [{ label: 'Tide shop', sealed: earlier.sealed }],
    lock: earlier.lock,
    copies: [{ passkeyID: 'fern', copy: client.sealCopy(earlierHalf, passkey, earlier.lock.salt) }],
  });

  const opened = await ctx.open();
  const ref = await opened.readFirstRef();

  const needs = await opened.host.readPorts((wired) =>
    opened.vault.readLockNeeds(wired, { operation: 'secrets.reveal', input: { ref } }),
  );

  const copy = needs?.copies.find((one) => one.passkeyID === 'fern');

  invariant(needs?.opens && copy !== undefined, 'the reveal needs the lock, and the copy came in');

  const privateKey = client.openCopy(copy.copy, passkey, needs.salt);

  invariant(privateKey, 'the passkey opens its copy');

  expect(client.openSealedKey(needs.opens.sealedKey, privateKey)).toBeString();
});

test.each([
  {
    holds: 'password' as const,
    sites: ['https://shop.test'],
    seal: (earlier: ReturnType<typeof buildEarlierLock>) => earlier.sealed,
    value: 'sow-deep-at-dawn-7',
    kept: {
      origins: ['https://shop.test'],
      methods: [],
      placement: { kind: 'typed', noun: 'password' },
    },
  },
  {
    holds: 'card' as const,
    sites: [],
    seal: (earlier: ReturnType<typeof buildEarlierLock>) =>
      sealEarlierValue(earlier.lock, '{"number":"4000111122223333","expiry":"11/31","code":"907"}'),
    value: '{"number":"4000111122223333","expiry":"11/31","code":"907"}',
    kept: buildCardSites(),
  },
])('it opens a $holds that an earlier nixie locked, after its recovery code', async (row) => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();
  const client = createTestLockClient();

  await ctx.bringIn({
    kept: [{ label: 'Tide shop', holds: row.holds, sites: row.sites, sealed: row.seal(earlier) }],
    lock: earlier.lock,
  });

  const opened = await ctx.open();
  const secretsKept = await opened.host.readPorts((wired) => opened.vault.entries.list({ wired }));
  const listed = await opened.readVault();
  const ref = await opened.readFirstRef();
  const before = await opened.you.act('secrets.reveal', { ref });
  const read = await opened.you.act('vault.read-lock', {});

  invariant(read.kind === 'done' && read.value.lock !== null, 'the lock came in');

  const view = read.value.lock;
  const recovery = { kind: 'recovery', code: earlier.code } as const;
  const privateKey = client.openCopy(view.recoveryCopy, recovery, view.salt);

  invariant(privateKey, 'the code opens the recovery copy');

  const passkey = { kind: 'passkey', passkeyID: 'fern' } as const;

  const added = await opened.you.act('vault.add-lock-copy', {
    publicKeyDigest: view.publicKeyDigest,
    passkeyID: 'fern',
    copy: client.sealCopy(privateKey, passkey, view.salt),
  });

  const needs = await opened.host.readPorts((wired) =>
    opened.vault.readLockNeeds(wired, {
      operation: 'secrets.reveal',
      input: { ref },
    }),
  );

  invariant(needs?.opens, 'the reveal opens the lock');

  const key = client.openSealedKey(needs.opens.sealedKey, privateKey);

  invariant(key !== null, 'the private half opens the key of the lock');

  const shown: { result: unknown } = { result: null };

  await opened.vault.runWithTapKey(
    opened.host.readPorts,
    { keyID: needs.opens.keyID, key, passkeyID: 'fern' },
    needs.for,
    async (noteAction) => {
      shown.result = await opened.you.act('secrets.reveal', { ref }, { onStarted: noteAction });

      return true;
    },
  );

  expect({
    entries: listed.entries.map((entry) => [entry.kind, entry.isLocked, entry.refs.length]),
    sites: secretsKept.kept.map((secret) => secret.sites),
    before,
    copies: view.copies,
    added,
    shown: shown.result,
  }).toStrictEqual({
    entries: [[row.holds, true, 1]],
    sites: [row.kept],
    before: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'locked' },
      sentence: 'That secret is sealed. It opens with a passkey.',
    },
    copies: [],
    added: {
      kind: 'done',
      actionID: expect.any(String),
      value: { passkeyID: 'fern' },
      sources: [{ type: 'vault.lock', id: expect.any(String) }],
    },
    shown: {
      kind: 'done',
      actionID: expect.any(String),
      value: { value: row.value },
      sources: [{ type: 'secrets.secret', id: expect.any(String) }],
    },
  });
});

test('it brings in no secret when one that is locked has no recovery copy, and names it', async () => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();

  const tried = await toSettledResult(
    ctx.bringIn({
      kept: [
        { label: 'Home mail', password: 'water-the-beans' },
        { label: 'Tide shop', sealed: earlier.sealed },
      ],
      lock: { ...earlier.lock, recoveryCopy: null },
    }),
  );

  const kept = await ctx.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('kind')
      .where((eb) => eb.or([eb('kind', 'like', 'secrets.%'), eb('kind', 'like', 'vault.%')]))
      .execute(),
  );

  const refusal =
    '“Tide shop” can’t come in, because no recovery code opens its lock. Unlock it in the earlier nixie first.';

  expect({ tried, kept }).toStrictEqual({
    tried: { status: 'rejected', reason: expect.objectContaining({ message: refusal }) },
    kept: [],
  });
});

test('it sets up locks that open, in place of the pair that an earlier nixie left with nothing locked', async () => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();
  const client = createTestLockClient();

  await ctx.bringIn({
    kept: [{ label: 'Tide shop', sealed: earlier.sealed }],
    lock: earlier.lock,
  });

  const opened = await ctx.open();
  const ref = await opened.readFirstRef();
  const row = await ctx.readSubjectID(ref);

  // The worker that ends an idle pair waits, so the pair of the earlier nixie is still there.
  await opened.you.act('kernel.pause', {});
  await opened.you.act('kernel.forget', { subject: { type: 'secrets.secret', id: row } });

  const needs = await opened.host.readPorts((wired) =>
    opened.vault.readLockNeeds(wired, {
      operation: 'vault.set-up-lock',
      input: {},
    }),
  );

  invariant(needs, 'a set-up needs the salt');

  const passkey = { kind: 'passkey', passkeyID: 'fern' } as const;
  const recovery = { kind: 'recovery', code: 'code-moss' } as const;

  const setUp = await opened.you.act('vault.set-up-lock', {
    publicKey: client.publicKey,
    passkeyID: 'fern',
    copy: client.sealCopy(client.privateKey, passkey, needs.salt),
    recoveryCopy: client.sealCopy(client.privateKey, recovery, needs.salt),
  });

  const read = await opened.you.act('vault.read-lock', {});

  const view = read.kind === 'done' ? read.value.lock : null;

  expect({
    setUp: setUp.kind,
    salt: view?.salt,
    opens: client.openCopy(view?.recoveryCopy ?? '', recovery, view?.salt ?? '') !== null,
  }).toStrictEqual({ setUp: 'done', salt: needs.salt, opens: true });
});
