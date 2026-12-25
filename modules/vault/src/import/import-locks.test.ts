import { expect, onTestFinished, test } from 'bun:test';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { createInstallation, createKernelPorts } from '@heynixie/kernel';
import type { ImportInto } from '@heynixie/kernel/import';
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
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createVault } from '../create-vault.ts';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { buildVaultParts } from '../test-utils/build-vault-parts.ts';
import { importLocks } from './import-locks.ts';
import { buildEarlierLock } from './test-utils/build-earlier-lock.ts';
import type { ImportedLock } from './types.ts';

interface EarlierEntry {
  readonly label: string;
  readonly value?: string;
  readonly sealed?: ReturnType<typeof buildEarlierLock>['sealed'];
}

interface Given {
  readonly kept: readonly EarlierEntry[];
  readonly lock: ImportedLock | null;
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
    into.write(async (tx, log) => {
      const act = { actorID: 'earlier-owner', atMs: 1000, newID: ids.uuid };

      const locked = given.kept.flatMap((entry) =>
        entry.sealed === undefined ? [] : [{ label: entry.label, sealed: entry.sealed }],
      );

      const locks = await importLocks(tx, log, {
        ...act,
        lock: given.lock,
        keys: locked.map((entry) => ({ label: entry.label, key: entry.sealed.key })),
      });

      const home = {
        feature: 'vault',
        type: 'entry',
        sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
      } as const;

      return secrets.importKept(tx, log, {
        ...act,
        kept: [
          ...given.kept.flatMap((entry) =>
            entry.value === undefined ? [] : [{ ...home, label: entry.label, value: entry.value }],
          ),
          ...locked.map((entry, index) => ({
            feature: home.feature,
            type: home.type,
            sites: home.sites,
            label: entry.label,
            sealed: {
              keyID: locks.keyIDs[index] ?? '',
              value: entry.sealed.value,
              boundTo: entry.sealed.boundTo,
            },
          })),
        ],
      });
    });

  return {
    store,

    // The subject that holds the present version of a secret.
    readSubjectID: async (ref: string) => {
      const read = await store.withReadTransaction((tx) =>
        sql`select subject_id from secrets_secret_current where ref = ${ref}`.execute(
          EVENTS_OWNER.toTables(tx),
        ),
      );

      return z.tuple([z.object({ subject_id: z.string() })]).parse(read.rows)[0].subject_id;
    },

    // Fills the installation, and gives the refs that the import brought in.
    bringIn: async (given: Given) => {
      const first = create();
      const brought: { refs: readonly string[] } = { refs: [] };

      const bring = async (into: ImportInto<'owner'>) => {
        const written = await write(into, given);

        brought.refs = written.refs;
      };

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

      return brought.refs;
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

      return {
        vault: built.vault,
        host: started.host,
        you: capabilityAllExcept(started.host, plan, owner, []),
      };
    },
  };
}

test('it opens a password that an earlier nixie locked, after its recovery code', async () => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();
  const client = createTestLockClient();

  const [ref] = await ctx.bringIn({
    kept: [{ label: 'Tide shop', sealed: earlier.sealed }],
    lock: earlier.lock,
  });

  invariant(ref !== undefined, 'the import brought the password in');

  const opened = await ctx.open();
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

  expect({ before, copies: view.copies, added, shown: shown.result }).toStrictEqual({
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
      value: { value: 'sow-deep-at-dawn-7' },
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
        { label: 'Home mail', value: 'water-the-beans' },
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

  const [ref] = await ctx.bringIn({
    kept: [{ label: 'Tide shop', sealed: earlier.sealed }],
    lock: earlier.lock,
  });

  invariant(ref !== undefined, 'the import brought the password in');

  const opened = await ctx.open();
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
