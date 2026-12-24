import { expect, onTestFinished, test } from 'bun:test';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { createInstallation, createKernelPorts, defineFeature } from '@heynixie/kernel';
import type { ImportInto } from '@heynixie/kernel/import';
import {
  buildTestPlan,
  capabilityAllExcept,
  createTestIDs,
  manualClock,
  startInstalledHost,
} from '@heynixie/kernel/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { withSecrets } from '../sealed/with-secrets.ts';
import { secrets } from '../service/secrets.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import { openWorkWeb } from '../test-utils/open-work-web.ts';
import { buildEarlierLock } from './test-utils/build-earlier-lock.ts';
import type { ImportedLock, ImportedSecret } from './types.ts';

interface Given {
  readonly kept: readonly ImportedSecret[];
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

  const sent: { readonly url: string; readonly auth: string }[] = [];

  const network = buildPlainNetwork({
    send: (url, init) => {
      sent.push({ url, auth: new Headers(init.headers).get('authorization') ?? '' });

      const reply =
        url === 'https://accounts.test/token'
          ? Response.json({ access_token: 'access-parsnip-1', expires_in: 3600 })
          : new Response('');

      return Promise.resolve(reply);
    },
  });

  const alsoKnown = new Set<string>();

  const ports = createKernelPorts();

  const create = () => {
    const service = secrets.create({
      alsoKnown,
      locks: {
        isPasskeyLive: (_wired, passkeyID) => Promise.resolve(passkeyID === 'fern'),
        readAskedAction: ports.readAskedAction,
        readActionWork: ports.readActionWork,
      },
    });

    const kit = defineFeature<object>()({
      name: 'mail',
      subjects: {},
      migrations: [],
      uses: { account: secrets.use({ type: 'account', isRevealable: true }) },
    });

    return { service, account: kit.uses.account, feature: kit.feature({ operations: {} }) };
  };

  const captured: { into: ImportInto<'owner'> | null } = { into: null };

  const write = (into: ImportInto<'owner'>, given: Given) =>
    into.write((tx, log) =>
      secrets.importKept(tx, log, {
        ...given,
        actorID: 'earlier-owner',
        atMs: 1000,
        newID: ids.uuid,
      }),
    );

  return {
    sent,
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
        captured.into = into;

        const written = await write(into, given);

        brought.refs = written.refs;
      };

      const created = await createInstallation(
        { ...store, close: () => Promise.resolve() },
        {
          ...opening,
          build: () => ({
            plan: buildTestPlan({ features: [first.feature], services: [first.service] }),
            imports: [bring],
          }),
        },
      );

      invariant(created.kind === 'created', created.kind);

      return brought.refs;
    },

    // Runs the import again, once the installation is made.
    bringInLate: (given: Given) => {
      invariant(captured.into !== null, 'an import ran');

      return write(captured.into, given);
    },
    open: async () => {
      const built = create();

      const plan = {
        features: [built.feature],
        services: [built.service],
        scrubText: built.service.scrubText,
        network: withSecrets(network, built.service.unsealing),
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
        account: built.account,
        service: built.service,
        host: started.host,
        you: capabilityAllExcept(started.host, plan, owner, []),
        web: openWorkWeb(withSecrets(network, built.service.unsealing), [
          'https://mail.test',
          'https://evil.test',
          'https://accounts.test',
        ]),
      };
    },
  };
}

test('it sends an imported password to its site and nowhere else', async () => {
  const ctx = await setupTest();

  const refs = await ctx.bringIn({
    kept: [
      {
        feature: 'mail',
        type: 'account',
        label: 'Home mail',
        shortID: 'acc_7k2d',
        sites: {
          origins: ['https://mail.test'],
          methods: ['GET'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
        value: 'water-the-beans',
      },
    ],
    lock: null,
  });

  const opened = await ctx.open();

  const secret = opened.account.seal(refs[0] ?? '');

  await opened.web.fetch('https://mail.test/inbox', { secret });

  const elsewhere = await toSettledResult(opened.web.fetch('https://evil.test/', { secret }));

  expect({
    sent: ctx.sent,
    elsewhere: elsewhere.status,
    scrubbed: opened.service.scrubText('water-the-beans'),
  }).toStrictEqual({
    sent: [{ url: 'https://mail.test/inbox', auth: 'Bearer water-the-beans' }],
    elsewhere: 'rejected',
    scrubbed: '[account removed: acc_7k2d]',
  });
});

test('it renews an imported sign-in at its provider', async () => {
  const ctx = await setupTest();

  const refs = await ctx.bringIn({
    kept: [
      {
        feature: 'mail',
        type: 'account',
        label: 'Home mail',
        sites: {
          origins: ['https://mail.test'],
          methods: ['GET'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
        value: 'refresh-leek-1',
        signIn: {
          tokenURL: 'https://accounts.test/token',
          origins: ['https://accounts.test'],
          clientID: 'nixie-garden',
        },
      },
    ],
    lock: null,
  });

  const opened = await ctx.open();

  await opened.web.fetch('https://mail.test/inbox', { secret: opened.account.seal(refs[0] ?? '') });

  expect(ctx.sent).toStrictEqual([
    { url: 'https://accounts.test/token', auth: '' },
    { url: 'https://mail.test/inbox', auth: 'Bearer access-parsnip-1' },
  ]);
});

test('it opens a password that an earlier nixie locked, after its recovery code', async () => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();
  const client = createTestLockClient();

  const [ref] = await ctx.bringIn({
    kept: [
      {
        feature: 'mail',
        type: 'account',
        label: 'Tide shop',
        sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
        sealed: earlier.sealed,
      },
    ],
    lock: earlier.lock,
  });

  invariant(ref !== undefined, 'the import brought the password in');

  const opened = await ctx.open();
  const before = await opened.you.act('secrets.reveal', { ref });
  const view = await opened.service.readLock();

  invariant(view !== null, 'the lock came in');

  const recovery = { kind: 'recovery', code: earlier.code } as const;
  const privateKey = client.openCopy(view.recoveryCopy, recovery, view.salt);

  invariant(privateKey, 'the code opens the recovery copy');

  const passkey = { kind: 'passkey', passkeyID: 'fern' } as const;

  const added = await opened.you.act('secrets.add-lock-copy', {
    publicKeyDigest: view.publicKeyDigest,
    passkeyID: 'fern',
    copy: client.sealCopy(privateKey, passkey, view.salt),
  });

  const needs = await opened.service.readLockNeeds({
    operation: 'secrets.reveal',
    input: { ref },
  });

  invariant(needs?.opens, 'the reveal opens the lock');

  const key = client.openSealedKey(needs.opens.sealedKey, privateKey);

  invariant(key !== null, 'the private half opens the key of the lock');

  const shown: { result: unknown } = { result: null };

  await opened.service.runWithTapKey(
    { lockID: needs.opens.lockID, key, passkeyID: 'fern' },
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
      sentence: 'That secret is locked. Open it with a passkey that has a copy of the lock’s key.',
    },
    copies: [],
    added: {
      kind: 'done',
      actionID: expect.any(String),
      value: { passkeyID: 'fern' },
      sources: [{ type: 'secrets.lock', id: expect.any(String) }],
    },
    shown: {
      kind: 'done',
      actionID: expect.any(String),
      value: { value: 'sow-deep-at-dawn-7' },
      sources: [{ type: 'secrets.secret', id: expect.any(String) }],
    },
  });
});

test('it lists what it brought in under the feature that holds it', async () => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();

  const [ref] = await ctx.bringIn({
    kept: [
      {
        feature: 'mail',
        type: 'account',
        label: 'Tide shop',
        sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
        sealed: earlier.sealed,
      },
    ],
    lock: earlier.lock,
  });

  const opened = await ctx.open();
  const list = await opened.host.readPorts((wired) => opened.account.list({ wired }));

  expect(list).toStrictEqual({
    kept: [
      {
        ref: ref ?? '',
        label: 'Tide shop',
        sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
        isEnded: false,
        isTooShortToScrub: null,
        fingerprint: null,
        lockID: expect.any(String),
        trouble: null,
      },
    ],
    removed: [],
  });
});

test('it brings in no secret when one that is locked has no recovery copy, and names it', async () => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();

  const sites = {
    origins: ['https://shop.test'],
    methods: [],
    placement: { kind: 'typed' },
  } as const;

  const tried = await toSettledResult(
    ctx.bringIn({
      kept: [
        { feature: 'mail', type: 'account', label: 'Home mail', sites, value: 'water-the-beans' },
        { feature: 'mail', type: 'account', label: 'Tide shop', sites, sealed: earlier.sealed },
      ],
      lock: { ...earlier.lock, recoveryCopy: null },
    }),
  );

  const kept = await ctx.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('kind')
      .where('kind', 'like', 'secrets.%')
      .execute(),
  );

  const refusal =
    '“Tide shop” can’t come in, because no recovery code opens its lock. Unlock it in the earlier nixie first.';

  expect({ tried, kept }).toStrictEqual({
    tried: { status: 'rejected', reason: expect.objectContaining({ message: refusal }) },
    kept: [],
  });
});

test('it refuses an import once the installation is made', async () => {
  const ctx = await setupTest();

  await ctx.bringIn({ kept: [], lock: null });

  const tried = await toSettledResult(ctx.bringInLate({ kept: [], lock: null }));

  expect(tried.status).toBe('rejected');
});

test('it sets up locks that open, in place of the pair that an earlier nixie left with nothing locked', async () => {
  const ctx = await setupTest();

  const earlier = buildEarlierLock();
  const client = createTestLockClient();

  const [ref] = await ctx.bringIn({
    kept: [
      {
        feature: 'mail',
        type: 'account',
        label: 'Tide shop',
        sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
        sealed: earlier.sealed,
      },
    ],
    lock: earlier.lock,
  });

  invariant(ref !== undefined, 'the import brought the password in');

  const opened = await ctx.open();
  const row = await ctx.readSubjectID(ref);

  // The worker that ends an idle pair waits, so the pair of the earlier nixie is still there.
  await opened.you.act('kernel.pause', {});
  await opened.you.act('kernel.forget', { subject: { type: 'secrets.secret', id: row } });

  const needs = await opened.service.readLockNeeds({
    operation: 'secrets.set-up-lock',
    input: {},
  });

  invariant(needs, 'a set-up needs the salt');

  const passkey = { kind: 'passkey', passkeyID: 'fern' } as const;
  const recovery = { kind: 'recovery', code: 'code-moss' } as const;

  const setUp = await opened.you.act('secrets.set-up-lock', {
    publicKey: client.publicKey,
    passkeyID: 'fern',
    copy: client.sealCopy(client.privateKey, passkey, needs.salt),
    recoveryCopy: client.sealCopy(client.privateKey, recovery, needs.salt),
  });

  const view = await opened.service.readLock();

  expect({
    setUp: setUp.kind,
    salt: view?.salt,
    opens: client.openCopy(view?.recoveryCopy ?? '', recovery, view?.salt ?? '') !== null,
  }).toStrictEqual({ setUp: 'done', salt: needs.salt, opens: true });
});
